package vn.utm.common.enums;

/** Lý do chốt sổ một khung snapshot hành trình bay thực tế. */
public enum SnapshotFlushReason {
    PERIODIC,
    LANDED,
    COMPLETED,
    CANCELLED,
    REVOKED,
    SHUTDOWN
}
