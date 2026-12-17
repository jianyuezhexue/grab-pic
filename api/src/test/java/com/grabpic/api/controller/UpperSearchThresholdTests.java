package com.grabpic.api.controller;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

import static org.junit.jupiter.api.Assertions.*;

class UpperSearchThresholdTests {
    private UpperSearchController controller(double minCosine) {
        return new UpperSearchController(null, null, null, null, "http://localhost", minCosine);
    }

    @Test void sharedSliderKeepsConfiguredDefaultAndIncreasesDistanceToTheRight() {
        var upper = controller(0.66);
        assertEquals(1 - 0.66, upper.maxDistance(null));
        assertEquals(upper.maxDistance(null), upper.maxDistance(0.55));
        assertEquals(0.14, upper.maxDistance(0.35), 1e-12);
        assertEquals(0.33, upper.maxDistance(0.54), 1e-12);
        assertEquals(0.44, upper.maxDistance(0.65), 1e-12);

        var custom = controller(0.72);
        assertEquals(1 - 0.72, custom.maxDistance(0.55));
        assertEquals(0.38, custom.maxDistance(0.65), 1e-12);
        assertEquals(0, controller(0.95).maxDistance(0.35));
    }

    @Test void seedAcceptsOptionalMatchThreshold() {
        var mapper = JsonMapper.builder().build();
        assertNull(mapper.readValue("{}", UpperSearchController.Seed.class).matchThreshold());
        var seed = mapper.readValue("""
            {"match_threshold":0.61}
            """, UpperSearchController.Seed.class);
        assertEquals(0.61, seed.matchThreshold());
    }

    @Test void rejectsInvalidSliderValues() {
        var upper = controller(0.66);
        for (double value : new double[]{0.349, 0.651, Double.NaN, Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY}) {
            var error = assertThrows(ResponseStatusException.class, () -> upper.maxDistance(value));
            assertEquals(HttpStatus.BAD_REQUEST, error.getStatusCode());
        }
    }
}
