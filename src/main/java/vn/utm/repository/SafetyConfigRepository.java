package vn.utm.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import vn.utm.model.SafetyConfig;

public interface SafetyConfigRepository extends JpaRepository<SafetyConfig, UUID>, JpaSpecificationExecutor<SafetyConfig> {
    Optional<SafetyConfig> findByCodeIgnoreCase(String code);
    List<SafetyConfig> findAllByActiveTrueAndDeletedAtIsNullOrderByCreatedAtAsc();
}
