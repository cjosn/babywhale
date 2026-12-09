package io.github.ccch1mneyyy.dsh_app.runtime

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RuntimeControllerTawcDefaultTest {
    @Test fun noSavedChoiceUsesTawcroot() {
        assertTrue(RuntimeController.defaultTawc(savedTawc = null, directSelected = false))
    }

    @Test fun directChoiceKeepsTawcrootOff() {
        assertFalse(RuntimeController.defaultTawc(savedTawc = null, directSelected = true))
    }

    @Test fun explicitTawcrootChoiceWins() {
        assertFalse(RuntimeController.defaultTawc(savedTawc = false, directSelected = false))
        assertTrue(RuntimeController.defaultTawc(savedTawc = true, directSelected = true))
    }
}
