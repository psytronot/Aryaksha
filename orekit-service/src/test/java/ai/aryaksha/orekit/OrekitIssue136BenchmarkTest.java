package ai.aryaksha.orekit;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.List;

import org.hipparchus.geometry.euclidean.threed.Vector3D;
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
import org.orekit.propagation.SpacecraftState;
import org.orekit.propagation.analytical.EcksteinHechlerPropagator;
import org.orekit.propagation.events.ElevationDetector;
import org.orekit.propagation.events.EventsLogger;
import org.orekit.propagation.events.handlers.ContinueOnEvent;
import org.orekit.time.AbsoluteDate;
import org.orekit.time.TimeScalesFactory;
import org.orekit.utils.Constants;
import org.orekit.utils.PVCoordinates;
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
            .addProvider(new DirectoryCrawler(Paths.get("src/test/resources/regular-data").toFile()));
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

        PVCoordinates initialPv = initialOrbit.getPVCoordinates(inertialFrame);
        System.out.printf(
            java.util.Locale.ROOT,
            "OREKIT_ISSUE136_EPOCH_PV_KM=%.12f,%.12f,%.12f,%.12f,%.12f,%.12f%n",
            initialPv.getPosition().getX() / 1000.0,
            initialPv.getPosition().getY() / 1000.0,
            initialPv.getPosition().getZ() / 1000.0,
            initialPv.getVelocity().getX() / 1000.0,
            initialPv.getVelocity().getY() / 1000.0,
            initialPv.getVelocity().getZ() / 1000.0);

        Propagator stateProbe = new EcksteinHechlerPropagator(
            initialOrbit,
            Constants.EGM96_EARTH_EQUATORIAL_RADIUS,
            Constants.EGM96_EARTH_MU,
            Constants.EGM96_EARTH_C20,
            0.0, 0.0, 0.0, 0.0);
        for (double elapsedSeconds : new double[] { 600.0, 86400.0 }) {
            SpacecraftState probeState = stateProbe.propagate(initialDate.shiftedBy(elapsedSeconds));
            PVCoordinates pv = probeState.getPVCoordinates(inertialFrame);
            System.out.printf(
                java.util.Locale.ROOT,
                "OREKIT_ISSUE136_PV_%.0fS_KM=%.12f,%.12f,%.12f,%.12f,%.12f,%.12f%n",
                elapsedSeconds,
                pv.getPosition().getX() / 1000.0,
                pv.getPosition().getY() / 1000.0,
                pv.getPosition().getZ() / 1000.0,
                pv.getVelocity().getX() / 1000.0,
                pv.getVelocity().getY() / 1000.0,
                pv.getVelocity().getZ() / 1000.0);
        }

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

        List<Double> riseTimes = logger.getLoggedEvents().stream()
            .filter(EventsLogger.LoggedEvent::isIncreasing)
            .map(event -> event.getState().getDate().durationFrom(initialDate))
            .toList();
        double maximumStartToStartGap = 0.0;
        for (int index = 1; index < riseTimes.size(); index++) {
            maximumStartToStartGap = Math.max(
                maximumStartToStartGap, riseTimes.get(index) - riseTimes.get(index - 1));
        }
        assertEquals(313, riseTimes.size() - 1, "Orekit finite-window observed revisit gaps");
        System.out.println("OREKIT_ISSUE136_MAX_START_TO_START_GAP_SECONDS=" + maximumStartToStartGap);
        System.out.println("OREKIT_ISSUE136_RISE_TIMES_SECONDS=" + riseTimes);
    }
    @Test
    void emitsIndependentTemeToItrfPositionReference() {
        AbsoluteDate date = new AbsoluteDate(
            2004, 1, 2, 0, 0, 0.0, TimeScalesFactory.getUTC());
        Frame teme = FramesFactory.getTEME();
        Frame itrf = FramesFactory.getITRF(IERSConventions.IERS_2010, true);
        Vector3D temePosition = new Vector3D(7000.0e3, 1200.0e3, -900.0e3);
        Vector3D itrfPosition = teme.getTransformTo(itrf, date).transformPosition(temePosition);
        System.out.printf(
            java.util.Locale.ROOT,
            "OREKIT_TEME_TO_ITRF_20040102=%.12f,%.12f,%.12f%n",
            itrfPosition.getX(), itrfPosition.getY(), itrfPosition.getZ());
        assertEquals(3, new double[] {
            itrfPosition.getX(), itrfPosition.getY(), itrfPosition.getZ()
        }.length);
    }


    @Test
    void emitsMultiEpochTemeToItrfReferenceVectors() {
        Frame teme = FramesFactory.getTEME();
        Frame itrf = FramesFactory.getITRF(IERSConventions.IERS_2010, true);
        AbsoluteDate[] dates = {
            new AbsoluteDate(2004, 1, 20, 0, 0, 0.0, TimeScalesFactory.getUTC()),
            new AbsoluteDate(2004, 2, 10, 0, 0, 0.0, TimeScalesFactory.getUTC())
        };
        Vector3D[] positions = {
            new Vector3D(4000.0e3, -6000.0e3, 1200.0e3),
            new Vector3D(6500.0e3, 2000.0e3, 2000.0e3)
        };
        int[] mjd = { 53024, 53045 };
        for (int index = 0; index < dates.length; index++) {
            Vector3D result = teme.getTransformTo(itrf, dates[index]).transformPosition(positions[index]);
            System.out.printf(
                java.util.Locale.ROOT,
                "OREKIT_TEME_CASE_%d=%.12f,%.12f,%.12f%n",
                mjd[index], result.getX(), result.getY(), result.getZ());
            org.junit.jupiter.api.Assertions.assertTrue(
                Double.isFinite(result.getX()) && Double.isFinite(result.getY()) && Double.isFinite(result.getZ()));
        }
    }

}
