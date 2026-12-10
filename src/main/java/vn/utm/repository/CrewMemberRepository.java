package vn.utm.repository;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import vn.utm.model.CrewMember;

public interface CrewMemberRepository extends JpaRepository<CrewMember, UUID>, JpaSpecificationExecutor<CrewMember> {
}
