package vn.utm.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import vn.utm.model.MonitoringDecision;

public interface MonitoringDecisionRepository extends JpaRepository<MonitoringDecision, UUID> {
    Optional<MonitoringDecision> findByDecisionId(String decisionId);
    List<MonitoringDecision> findTop50ByActiveTrueAndDeletedAtIsNullOrderByReceivedAtUtcDesc();
    long countByActiveTrueAndDeletedAtIsNull();
}
