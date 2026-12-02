package ai.aryaksha.orekit;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.hipparchus.util.FastMath;
import java.nio.file.Paths;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.orekit.data.DirectoryCrawler;
import org.orekit.data.DataContext;
import org.orekit.bodies.GeodeticPoint;
import org.orekit.bodies.OneAxisEllipsoid;
import org.orekit.frames.Frame;
import org.orekit.frames.FramesFactory;
import org.orekit.frames.TopocentricFrame;
import org.orekit.orbits.KeplerianOrbit;
import org.orekit.orbits.Orbit;
import org.orekit.orbits.PositionAngleType;
import org.orekit.propagation.Propagator;
import org.orekit.propagation.analytical.EcksteinHechlerPropagator;
import org.orekit.propagation.events.ElevationDetector;
import org.orekit.propagation.events.EventsLogger;
import org.orekit.propagation.events.handlers.ContinueOnEvent;
import org.orekit.time.AbsoluteDate;
import org.orekit.time.TimeScalesFactory;
import org.orekit.utils.Constants;
import org.orekit.utils.IERSConventions;

/**
 * Reproduction of Orekit's historical ElevationDetectorTest.testIssue136.
 * The benchmark intentionally retains the original orbit, station and detector
 * settings so that a future Aryaksha comparison does not drift from the oracle.
 */
class OrekitIssue136BenchmarkTest {

    @BeforeAll
    static void loadPinnedOrekitData() {
        DataContext.getDefault().getDataProvidersManager()
            .addProvider(new DirectoryCrawler(Paths.get("orekit-service/src/test/resources/regular-data").toFile()));
    }

    @Test
    void reproducesFortyDayIssue136RiseAndSetCounts() {
        AbsoluteDate initialDate = new AbsoluteDate(
            2004, 1, 1, 23, 30, 0.0, TimeScalesFactory.getUTC());
        Frame inertialFrame = FramesFactory.getEME2000();
        Orbit initialOrbit = new KeplerianOrbit(
            6828137.005,
            7.322641382145889e-10,
            1.6967079057368113,
            0.0,
            1.658054062748353,
            0.0001223149429077902,
            PositionAngleType.MEAN,
            inertialFrame,
            initialDate,
            Constants.EIGEN5C_EARTH_MU);

        Propagator propagator = new EcksteinHechlerPropagator(
            initialOrbit,
            Constants.EGM96_EARTH_EQUATORIAL_RADIUS,
            Constants.EGM96_EARTH_MU,
            Constants.EGM96_EARTH_C20,
            0.0, 0.0, 0.0, 0.0);

        OneAxisEllipsoid earth = new OneAxisEllipsoid(
            6378137.0,
            1.0 / 298.257223563,
            FramesFactory.getITRF(IERSConventions.IERS_2010, true));

        GeodeticPoint station = new GeodeticPoint(
            FastMath.toRadians(64.0),
            FastMath.toRadians(-147.5),
            160.0);
        TopocentricFrame topocentric = new TopocentricFrame(earth, station, "station1");

        ElevationDetector detector = new ElevationDetector(120.0, 10.0, topocentric)
            .withConstantElevation(FastMath.toRadians(5.0))
            .withHandler(new ContinueOnEvent());

        EventsLogger logger = new EventsLogger();
        propagator.addEventDetector(logger.monitorDetector(detector));
        propagator.propagate(initialDate.shiftedBy(40.0 * Constants.JULIAN_DAY));

        long rises = logger.getLoggedEvents().stream()
            .filter(EventsLogger.LoggedEvent::isIncreasing).count();
        long sets = logger.getLoggedEvents().size() - rises;

        assertEquals(314, rises, "Orekit testIssue136 ascending events");
        assertEquals(314, sets, "Orekit testIssue136 descending events");
    }
}
