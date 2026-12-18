package vn.utm.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import vn.utm.model.FlightTrajectorySnapshot;

public interface FlightTrajectorySnapshotRepository extends JpaRepository<FlightTrajectorySnapshot, UUID> {
    List<FlightTrajectorySnapshot> findByFlightIdOrderByWindowIndexAsc(UUID flightId);

    Optional<FlightTrajectorySnapshot> findTopByFlightIdOrderByWindowIndexDesc(UUID flightId);

    long countByFlightId(UUID flightId);
}
