package vn.utm.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import vn.utm.model.Vertiport;

public interface VertiportRepository extends JpaRepository<Vertiport, UUID> {
    Optional<Vertiport> findByCodeIgnoreCase(String code);

    List<Vertiport> findByActiveTrueOrderByCreatedAtDesc();

    List<Vertiport> findByActiveTrueAndApprovalStatusOrderByCreatedAtDesc(String approvalStatus);
}
