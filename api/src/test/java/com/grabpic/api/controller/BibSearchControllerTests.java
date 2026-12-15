package com.grabpic.api.controller;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.*;

class BibSearchControllerTests {
    @Test
    void preservesPrefixesAndLeadingZeros() {
        assertEquals("C0017", BibSearchController.normalize(" c0017 "));
        assertEquals("0007", BibSearchController.normalize("0007"));
        assertNotEquals(BibSearchController.normalize("A007"), BibSearchController.normalize("B007"));
    }

    @Test
    void rejectsEmptyAmbiguousAndWildcardQueries() {
        for (String value : new String[]{null,"","  ","A","123%","12 34","?3","1_","1234567890123456789012345"}) {
            assertThrows(ResponseStatusException.class, () -> BibSearchController.normalize(value));
        }
    }
}
