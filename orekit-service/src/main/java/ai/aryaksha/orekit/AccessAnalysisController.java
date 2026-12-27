package ai.aryaksha.orekit;

import java.util.Comparator;
import java.util.List;
import java.util.Map;

import org.hipparchus.util.FastMath;
import org.orekit.bodies.GeodeticPoint;
import org.orekit.bodies.OneAxisEllipsoid;
import org.orekit.data.ClasspathCrawler;
import org.orekit.data.DataContext;
import org.orekit.frames.Frame;
import org.orekit.frames.FramesFactory;
import org.orekit.frames.TopocentricFrame;
import org.orekit.orbits.KeplerianOrbit;
import org.orekit.orbits.Orbit;
import org.orekit.orbits.PositionAngleType;
import org.orekit.propagation.Propagator;
import org.orekit.propagation.events.ElevationDetector;
import org.orekit.propagation.events.EventsLogger;
import org.orekit.propagation.events.handlers.ContinueOnEvent;
import org.orekit.propagation.analytical.EcksteinHechlerPropagator;
import org.orekit.time.AbsoluteDate;
import org.orekit.time.TimeScalesFactory;
import org.orekit.utils.Constants;
import org.orekit.utils.IERSConventions;
import org.springframework.http.HttpStatus;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.*;

/**
 * High-fidelity (for the declared EGM96 C20-only model) access-event analysis.
 * This is deliberately separate from the lightweight browser-side J2-secular
 * approximation so the response cannot be mistaken for the same force model.
 */
@RestController
@RequestMapping("/api/v1/access")
public class AccessAnalysisController {
    private static final double MAX_DURATION_SECONDS = 40.0 * Constants.JULIAN_DAY;
    private static final int MAX_EVENTS = 20_000;
    /** Work grows with the number of checks, so without a limit one request could keep the CPU busy for years. */
    private static final double MAX_CHECKS = 120_000;
    private static volatile boolean referenceDataRegistered;

    public record AccessRequest(
        String epochUtc,
        double semiMajorAxisM,
        double eccentricity,
        double inclinationRad,
        double raanRad,
        double argumentOfPerigeeRad,
        double meanAnomalyRad,
        double stationLatitudeDeg,
        double stationLongitudeDeg,
        double stationAltitudeM,
        double elevationMaskDeg,
        double durationSeconds,
        double maxCheckSeconds,
        double eventThresholdSeconds
    ) {}

    public record AccessEvent(String direction, double elapsedSeconds, String epochUtc) {}
    public record AccessResponse(
        boolean valid,
        String engine,
        String engineVersion,
        String propagationModel,
        String inertialFrame,
        String terrestrialFrame,
        String earthOrientation,
        String timeScale,
        double durationSeconds,
        int risingEvents,
        int settingEvents,
        Double maximumStartToStartGapSeconds,
        List<AccessEvent> events,
        List<String> assumptions
    ) {}

    @PostMapping("/analysis")
    public AccessResponse analyze(@RequestBody AccessRequest input) {
        validate(input);
        registerReferenceData();

        AbsoluteDate epoch = new AbsoluteDate(input.epochUtc(), TimeScalesFactory.getUTC());
        Frame inertial = FramesFactory.getEME2000();
        Orbit initialOrbit = new KeplerianOrbit(
            input.semiMajorAxisM(), input.eccentricity(), input.inclinationRad(),
            input.raanRad(), input.argumentOfPerigeeRad(), input.meanAnomalyRad(),
            PositionAngleType.MEAN, inertial, epoch, Constants.EGM96_EARTH_MU
        );

        Propagator propagator = new EcksteinHechlerPropagator(
            initialOrbit,
            Constants.EGM96_EARTH_EQUATORIAL_RADIUS,
            Constants.EGM96_EARTH_MU,
            Constants.EGM96_EARTH_C20,
            0.0, 0.0, 0.0, 0.0
        );

        OneAxisEllipsoid earth = new OneAxisEllipsoid(
            Constants.WGS84_EARTH_EQUATORIAL_RADIUS,
            Constants.WGS84_EARTH_FLATTENING,
            FramesFactory.getITRF(IERSConventions.IERS_2010, true)
        );
        TopocentricFrame station = new TopocentricFrame(
            earth,
            new GeodeticPoint(
                FastMath.toRadians(input.stationLatitudeDeg()),
                FastMath.toRadians(input.stationLongitudeDeg()),
                input.stationAltitudeM()
            ),
            "aryaksha-access-station"
        );
        ElevationDetector detector = new ElevationDetector(
            input.maxCheckSeconds(), input.eventThresholdSeconds(), station
        ).withConstantElevation(FastMath.toRadians(input.elevationMaskDeg()))
         .withHandler(new ContinueOnEvent());

        EventsLogger logger = new EventsLogger();
        propagator.addEventDetector(logger.monitorDetector(detector));
        propagator.propagate(epoch.shiftedBy(input.durationSeconds()));

        List<AccessEvent> events = logger.getLoggedEvents().stream()
            .map(event -> new AccessEvent(
                event.isIncreasing() ? "RISE" : "SET",
                event.getState().getDate().durationFrom(epoch),
                event.getState().getDate().toString(TimeScalesFactory.getUTC())
            ))
            .sorted(Comparator.comparingDouble(AccessEvent::elapsedSeconds))
            .toList();

        if (events.size() > MAX_EVENTS) {
            throw new IllegalStateException("Access analysis exceeded the 20,000-event response budget.");
        }
        long rises = events.stream().filter(event -> "RISE".equals(event.direction())).count();
        long sets = events.size() - rises;
        List<Double> riseTimes = events.stream()
            .filter(event -> "RISE".equals(event.direction()))
            .map(AccessEvent::elapsedSeconds)
            .toList();
        Double maximumGap = null;
        for (int index = 1; index < riseTimes.size(); index++) {
            double gap = riseTimes.get(index) - riseTimes.get(index - 1);
            maximumGap = maximumGap == null ? gap : Math.max(maximumGap, gap);
        }

        return new AccessResponse(
            true, "Orekit", "13.1.9", "Eckstein-Hechler analytical propagation; EGM96 C20 only",
            "EME2000", "ITRF", "IERS 2010 with packaged finals2000A data", "UTC",
            input.durationSeconds(), (int) rises, (int) sets, maximumGap, events,
            List.of(
                "Orekit 13.1.9; Java 21; Apache-2.0",
                "Force model: Eckstein-Hechler with EGM96 radius, mu and C20; C30-C60 set to zero",
                "Earth shape: WGS84 ellipsoid; terrestrial frame: ITRF using IERS 2010 conventions",
                "Earth-orientation data: packaged, date-limited IERS finals2000A reference rows MJD 53004-53046",
                "Station altitude is metres; station latitude/longitude and elevation mask are degrees",
                "Access event max-check and convergence settings are caller-supplied",
                "This model is not a full geopotential, drag, SRP or third-body solution"
            )
        );
    }

    private static synchronized void registerReferenceData() {
        if (!referenceDataRegistered) {
            DataContext.getDefault().getDataProvidersManager()
                .addProvider(new ClasspathCrawler("regular-data/finals2000A.all", "regular-data/tai-utc.dat", "regular-data/itrf-versions.conf"));
            referenceDataRegistered = true;
        }
    }

    private void validate(AccessRequest input) {
        if (input == null || input.epochUtc() == null || input.epochUtc().isBlank()
            || !List.of(input.semiMajorAxisM(), input.eccentricity(), input.inclinationRad(),
                input.raanRad(), input.argumentOfPerigeeRad(), input.meanAnomalyRad(),
                input.stationLatitudeDeg(), input.stationLongitudeDeg(), input.stationAltitudeM(),
                input.elevationMaskDeg(), input.durationSeconds(), input.maxCheckSeconds(),
                input.eventThresholdSeconds()).stream().allMatch(Double::isFinite)) {
            throw new IllegalArgumentException("All access-analysis fields must be present and finite.");
        }
        if (input.semiMajorAxisM() < Constants.WGS84_EARTH_EQUATORIAL_RADIUS + 120_000.0) {
            throw new IllegalArgumentException("Semi-major axis must be at least 120 km above the WGS84 equatorial radius.");
        }
        if (input.eccentricity() < 0.0 || input.eccentricity() > 0.1) {
            throw new IllegalArgumentException("Eckstein-Hechler access analysis supports eccentricity in [0, 0.1].");
        }
        if (input.inclinationRad() < 0.0 || input.inclinationRad() > Math.PI) {
            throw new IllegalArgumentException("Inclination must be in [0, pi] radians.");
        }
        if (Math.abs(input.raanRad()) > 100.0 * Math.PI || Math.abs(input.argumentOfPerigeeRad()) > 100.0 * Math.PI
            || Math.abs(input.meanAnomalyRad()) > 100.0 * Math.PI) {
            throw new IllegalArgumentException("Angular elements must be finite radians within +/-100 pi.");
        }
        if (input.stationLatitudeDeg() < -90.0 || input.stationLatitudeDeg() > 90.0
            || input.stationLongitudeDeg() < -180.0 || input.stationLongitudeDeg() > 180.0
            || input.stationAltitudeM() < -500.0 || input.stationAltitudeM() > 10_000.0) {
            throw new IllegalArgumentException("Ground-station coordinates or altitude are outside the supported WGS84 domain.");
        }
        if (input.elevationMaskDeg() < 0.0 || input.elevationMaskDeg() >= 90.0) {
            throw new IllegalArgumentException("Elevation mask must be in [0, 90) degrees.");
        }
        if (input.durationSeconds() <= 0.0 || input.durationSeconds() > MAX_DURATION_SECONDS) {
            throw new IllegalArgumentException("Duration must be greater than zero and no more than 40 Julian days.");
        }
        if (input.maxCheckSeconds() <= 0.0 || input.maxCheckSeconds() > 600.0
            || input.eventThresholdSeconds() <= 0.0 || input.eventThresholdSeconds() > 60.0) {
            throw new IllegalArgumentException("Event max-check must be in (0, 600] seconds and convergence threshold in (0, 60] seconds.");
        }
        if (input.durationSeconds() / input.maxCheckSeconds() > MAX_CHECKS) {
            throw new IllegalArgumentException("Duration divided by event max-check must be no more than 120,000. Use a shorter duration or a larger max-check.");
        }
    }

    @ExceptionHandler(IllegalArgumentException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public Map<String, String> invalidInput(IllegalArgumentException exception) {
        return Map.of("error", exception.getMessage());
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public Map<String, String> unreadableBody() {
        return Map.of("error", "Request body must be valid JSON.");
    }
}
