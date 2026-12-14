package vn.utm.dto.response;
import java.time.Instant;
import java.util.UUID;
import vn.utm.model.UserAccount;
public record AuthResponse(UUID id, String username, String fullName, String email, String phone, String avatarUrl, String role,
                           vn.utm.common.enums.AccountType accountType, String displayName, String nationalId,
                           String companyName, String taxCode, String representative, String address, String licenseNumber,
                           boolean deleteRequested, Instant deleteRequestedAt, String deleteRequestReason) {
    public static AuthResponse from(UserAccount account) {
        return new AuthResponse(account.getId(), account.getUsername(), account.getFullName(),
                account.getEmail(), account.getPhone(), account.getAvatarUrl(), account.getRole().getCode(),
                account.getAccountType(), account.displayName(), account.getNationalId(),
                account.getCompanyName(), account.getTaxCode(), account.getRepresentative(),
                account.getAddress(), account.getLicenseNumber(),
                account.isDeleteRequested(), account.getDeleteRequestedAt(), account.getDeleteRequestReason());
    }
}
