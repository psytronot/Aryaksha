package ai.aryaksha.orekit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class AccessAnalysisControllerTest {
    private final AccessAnalysisController controller = new AccessAnalysisController();
    private final MockMvc http = MockMvcBuilders.standaloneSetup(controller).build();

    private static final String ISSUE_136_REQUEST = """
        {
          "epochUtc": "2004-01-01T23:30:00Z",
          "semiMajorAxisM": 6828137.005,
          "eccentricity": 7.322641382145889e-10,
          "inclinationRad": 1.6967079057368113,
          "raanRad": 0.0,
          "argumentOfPerigeeRad": 1.658054062748353,
          "meanAnomalyRad": 0.0001223149429077902,
          "stationLatitudeDeg": 64.0,
          "stationLongitudeDeg": -147.5,
          "stationAltitudeM": 160.0,
          "elevationMaskDeg": 5.0,
          "durationSeconds": 3456000.0,
          "maxCheckSeconds": 120.0,
          "eventThresholdSeconds": 10.0
        }
        """;

    @Test
    void reproducesIssue136AccessEventsThroughDeployedEndpoint() throws Exception {
        http.perform(post("/api/v1/access/analysis")
                .contentType(MediaType.APPLICATION_JSON)
                .content(ISSUE_136_REQUEST))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.valid").value(true))
            .andExpect(jsonPath("$.engine").value("Orekit"))
            .andExpect(jsonPath("$.engineVersion").value("13.1.9"))
            .andExpect(jsonPath("$.propagationModel").value("Eckstein-Hechler analytical propagation; EGM96 C20 only"))
            .andExpect(jsonPath("$.inertialFrame").value("EME2000"))
            .andExpect(jsonPath("$.terrestrialFrame").value("ITRF"))
            .andExpect(jsonPath("$.earthOrientation").value("IERS 2010 with packaged finals2000A data"))
            .andExpect(jsonPath("$.risingEvents").value(314))
            .andExpect(jsonPath("$.settingEvents").value(314))
            .andExpect(jsonPath("$.events.length()").value(628))
            .andExpect(jsonPath("$.maximumStartToStartGapSeconds").isNumber());
    }

    @Test
    void rejectsInvalidAccessAnalysisInputs() throws Exception {
        http.perform(post("/api/v1/access/analysis")
                .contentType(MediaType.APPLICATION_JSON)
                .content(ISSUE_136_REQUEST.replace("\"durationSeconds\": 3456000.0", "\"durationSeconds\": 3456001.0")))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.error").value(org.hamcrest.Matchers.containsString("40 Julian days")));
    }

    @Test
    @Timeout(value = 30, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
    void rejectsRequestsThatWouldKeepTheEngineBusy() throws Exception {
        // 40 days checked every 28.7 s is just over the limit; every microsecond would never finish.
        for (String step : new String[] {"28.7", "0.000001"}) {
            http.perform(post("/api/v1/access/analysis")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(ISSUE_136_REQUEST.replace("\"maxCheckSeconds\": 120.0", "\"maxCheckSeconds\": " + step)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value(org.hamcrest.Matchers.containsString("120,000")));
        }
        http.perform(post("/api/v1/access/analysis")
                .contentType(MediaType.APPLICATION_JSON)
                .content(ISSUE_136_REQUEST.replace("\"maxCheckSeconds\": 120.0", "\"maxCheckSeconds\": 28.8")))
            .andExpect(status().isOk());
    }

    @Test
    void rejectsMalformedAccessAnalysisJson() throws Exception {
        http.perform(post("/api/v1/access/analysis")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"epochUtc\":"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.error").value("Request body must be valid JSON."));
    }
}
