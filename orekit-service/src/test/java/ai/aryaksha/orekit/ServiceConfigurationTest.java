package ai.aryaksha.orekit;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.env.Environment;

// The hosting platform chooses the listening port through PORT, so the packaged settings must honour it.
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK, properties = "PORT=18099")
class ServiceConfigurationTest {
    @Autowired
    private Environment environment;

    @Test
    void listensOnThePortAssignedByTheHost() {
        assertEquals("18099", environment.getProperty("server.port"));
        assertEquals("aryaksha-orekit-service", environment.getProperty("spring.application.name"));
    }
}
