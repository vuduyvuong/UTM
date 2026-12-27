-- Apply ONCE to a new, empty H2 database. Existing tables/data are not migrated.

CREATE TABLE roles (
    id UUID NOT NULL PRIMARY KEY,
    created_at TIMESTAMP(6) NOT NULL,
    updated_at TIMESTAMP(6) NOT NULL,
    created_by UUID NULL,
    updated_by UUID NULL,
    deleted_at TIMESTAMP(6) NULL,
    deleted_by UUID NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    code VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    description VARCHAR(255) NULL,
    is_system BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE users (
    id UUID NOT NULL PRIMARY KEY,
    created_at TIMESTAMP(6) NOT NULL,
    updated_at TIMESTAMP(6) NOT NULL,
    created_by UUID NULL,
    updated_by UUID NULL,
    deleted_at TIMESTAMP(6) NULL,
    deleted_by UUID NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    role_id UUID NOT NULL REFERENCES roles(id),
    account_type VARCHAR(20) NOT NULL DEFAULT 'INDIVIDUAL'
        CHECK (account_type IN ('INDIVIDUAL', 'BUSINESS')),
    national_id VARCHAR(50) NULL,
    company_name VARCHAR(255) NULL,
    tax_code VARCHAR(50) NULL,
    representative VARCHAR(100) NULL,
    address VARCHAR(255) NULL,
    license_number VARCHAR(100) NULL,
    username VARCHAR(50) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(100) NOT NULL UNIQUE,
    phone VARCHAR(20) NOT NULL,
    avatar_url VARCHAR(255) NULL,
    last_login_at TIMESTAMP(6) NULL,
    is_locked BOOLEAN NOT NULL DEFAULT FALSE,
    login_fail_count INT NOT NULL DEFAULT 0
);

CREATE TABLE drones (
    id UUID NOT NULL PRIMARY KEY,
    created_at TIMESTAMP(6) NOT NULL,
    updated_at TIMESTAMP(6) NOT NULL,
    created_by UUID NULL,
    updated_by UUID NULL,
    deleted_at TIMESTAMP(6) NULL,
    deleted_by UUID NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    owner_id UUID NOT NULL REFERENCES users(id),
    serial_number VARCHAR(100) NOT NULL UNIQUE,
    model VARCHAR(100) NOT NULL,
    drone_type VARCHAR(20) NULL CONSTRAINT ck_drones_type CHECK (drone_type IN ('MULTIROTOR', 'FIXED_WING', 'HYBRID')),
    max_flight_time INT NOT NULL CHECK (max_flight_time > 0),
    max_speed DOUBLE PRECISION NOT NULL CHECK (max_speed > 0)
);

CREATE TABLE flight_plans (
    id UUID NOT NULL PRIMARY KEY,
    created_at TIMESTAMP(6) NOT NULL,
    updated_at TIMESTAMP(6) NOT NULL,
    created_by UUID NULL,
    updated_by UUID NULL,
    deleted_at TIMESTAMP(6) NULL,
    deleted_by UUID NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    drone_id UUID NOT NULL REFERENCES drones(id),
    operator_id UUID NOT NULL REFERENCES users(id),
    start_time TIMESTAMP(6) NOT NULL,
    end_time TIMESTAMP(6) NOT NULL,
    trajectory_json CLOB NOT NULL,
    submission_id UUID NULL,
    uav_count INT NOT NULL DEFAULT 1,
    departure_name VARCHAR(255) NULL,
    destination_name VARCHAR(255) NULL,
    altitude_reference VARCHAR(10) NOT NULL DEFAULT 'AGL',
    reviewed_at TIMESTAMP(6) NULL,
    reviewed_by UUID NULL,
    review_note VARCHAR(1000) NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    CONSTRAINT ck_flight_time CHECK (end_time > start_time),
    CONSTRAINT ck_flight_status CHECK (status IN ('PENDING','APPROVED','REJECTED','ACTIVE','COMPLETED','CANCELLED'))
);

CREATE TABLE system_logs (
    id UUID NOT NULL PRIMARY KEY,
    created_at TIMESTAMP(6) NOT NULL,
    updated_at TIMESTAMP(6) NOT NULL,
    created_by UUID NULL,
    updated_by UUID NULL,
    deleted_at TIMESTAMP(6) NULL,
    deleted_by UUID NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    user_id UUID NULL REFERENCES users(id),
    action_type VARCHAR(50) NOT NULL,
    details CLOB NULL
);

CREATE TABLE integration_deliveries (
    id UUID NOT NULL PRIMARY KEY,
    created_at TIMESTAMP(6) NOT NULL,
    updated_at TIMESTAMP(6) NOT NULL,
    created_by UUID NULL,
    updated_by UUID NULL,
    deleted_at TIMESTAMP(6) NULL,
    deleted_by UUID NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    flight_id UUID NOT NULL REFERENCES flight_plans(id),
    target VARCHAR(20) NOT NULL,
    event_type VARCHAR(80) NOT NULL,
    flight_status VARCHAR(20) NOT NULL,
    status VARCHAR(30) NOT NULL,
    payload_json CLOB NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    last_attempt_at TIMESTAMP(6) NULL,
    delivered_at TIMESTAMP(6) NULL,
    last_error VARCHAR(1000) NULL,
    receipt VARCHAR(1000) NULL,
    CONSTRAINT ux_delivery_event UNIQUE (flight_id, target, event_type, flight_status)
);
CREATE INDEX ix_delivery_status ON integration_deliveries(status, created_at);

CREATE TABLE flight_trajectory_snapshots (
    id UUID NOT NULL PRIMARY KEY,
    created_at TIMESTAMP(6) NOT NULL,
    updated_at TIMESTAMP(6) NOT NULL,
    created_by UUID NULL,
    updated_by UUID NULL,
    deleted_at TIMESTAMP(6) NULL,
    deleted_by UUID NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    flight_id UUID NOT NULL REFERENCES flight_plans(id),
    drone_id UUID NOT NULL REFERENCES drones(id),
    window_index INT NOT NULL,
    window_start_utc TIMESTAMP(6) NOT NULL,
    window_end_utc TIMESTAMP(6) NOT NULL,
    end_latitude DOUBLE PRECISION NULL,
    end_longitude DOUBLE PRECISION NULL,
    end_altitude DOUBLE PRECISION NULL,
    end_heading DOUBLE PRECISION NULL,
    end_speed DOUBLE PRECISION NULL,
    events_json CLOB NOT NULL,
    raw_point_count INT NOT NULL DEFAULT 0,
    retained_point_count INT NOT NULL DEFAULT 0,
    flush_reason VARCHAR(30) NOT NULL DEFAULT 'PERIODIC',
    CONSTRAINT ux_snapshot_flight_window UNIQUE (flight_id, window_index)
);
CREATE INDEX ix_snapshot_flight_window ON flight_trajectory_snapshots(flight_id, window_index);

CREATE TABLE geozones (
    id UUID NOT NULL PRIMARY KEY,
    created_at TIMESTAMP(6) NOT NULL,
    updated_at TIMESTAMP(6) NOT NULL,
    created_by UUID NULL,
    updated_by UUID NULL,
    deleted_at TIMESTAMP(6) NULL,
    deleted_by UUID NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    user_id UUID NULL REFERENCES users(id),
    code VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(150) NOT NULL,
    zone_type VARCHAR(30) NOT NULL,
    category VARCHAR(20) NOT NULL,
    center_lat DOUBLE PRECISION NOT NULL,
    center_lng DOUBLE PRECISION NOT NULL,
    radius_meters DOUBLE PRECISION NOT NULL,
    min_altitude_m DOUBLE PRECISION NOT NULL,
    max_altitude_m DOUBLE PRECISION NOT NULL DEFAULT 120.0,
    effective_from TIMESTAMP(6) NULL,
    effective_to TIMESTAMP(6) NULL,
    description VARCHAR(500) NULL
);

CREATE TABLE safety_configs (
    id UUID NOT NULL PRIMARY KEY,
    created_at TIMESTAMP(6) NOT NULL,
    updated_at TIMESTAMP(6) NOT NULL,
    created_by UUID NULL,
    updated_by UUID NULL,
    deleted_at TIMESTAMP(6) NULL,
    deleted_by UUID NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    user_id UUID NULL REFERENCES users(id),
    code VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(150) NOT NULL,
    horizontal_separation_m DOUBLE PRECISION NOT NULL DEFAULT 50.0,
    vertical_separation_m DOUBLE PRECISION NOT NULL DEFAULT 20.0,
    time_buffer_sec INT NOT NULL DEFAULT 60,
    max_allowed_altitude_m DOUBLE PRECISION NOT NULL DEFAULT 120.0,
    auto_approve_max_altitude_m DOUBLE PRECISION NOT NULL DEFAULT 50.0,
    allow_auto_approve_green_zone BOOLEAN NOT NULL DEFAULT TRUE,
    require_cert_for_restricted BOOLEAN NOT NULL DEFAULT TRUE,
    description VARCHAR(500) NULL
);

CREATE TABLE crew_members (
    id UUID NOT NULL PRIMARY KEY,
    created_at TIMESTAMP(6) NOT NULL,
    updated_at TIMESTAMP(6) NOT NULL,
    created_by UUID NULL,
    updated_by UUID NULL,
    deleted_at TIMESTAMP(6) NULL,
    deleted_by UUID NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    operator_id UUID NOT NULL REFERENCES users(id),
    full_name VARCHAR(100) NOT NULL,
    phone VARCHAR(20) NULL,
    email VARCHAR(100) NULL,
    identity_number VARCHAR(50) NULL,
    certificate_code VARCHAR(100) NULL,
    certificate_type VARCHAR(50) NULL,
    certificate_expiry DATE NULL,
    verification_status VARCHAR(20) NULL DEFAULT 'PENDING',
    verified_at TIMESTAMP(6) NULL,
    verified_by UUID NULL,
    verification_note VARCHAR(500) NULL,
    delete_requested BOOLEAN NULL DEFAULT FALSE,
    delete_requested_at TIMESTAMP(6) NULL,
    delete_requested_by UUID NULL,
    delete_request_reason VARCHAR(500) NULL,
    restore_requested BOOLEAN NULL DEFAULT FALSE,
    restore_requested_at TIMESTAMP(6) NULL,
    restore_requested_by UUID NULL,
    restore_request_reason VARCHAR(500) NULL
);

CREATE INDEX ix_drones_owner ON drones(owner_id, is_active);
CREATE UNIQUE INDEX ux_users_tax_code ON users(tax_code);
CREATE INDEX ix_flights_operator ON flight_plans(operator_id, is_active, created_at);
CREATE INDEX ix_flights_drone ON flight_plans(drone_id, status);
CREATE INDEX ix_flights_status ON flight_plans(status, is_active);
CREATE INDEX ix_logs_user ON system_logs(user_id, created_at);
CREATE INDEX ix_logs_action ON system_logs(action_type, created_at);
CREATE INDEX ix_geozones_active ON geozones(is_active, zone_type, category);
CREATE INDEX ix_safety_configs_active ON safety_configs(is_active, code);
CREATE INDEX ix_crew_operator ON crew_members(operator_id, is_active);

CREATE TABLE monitoring_decisions (
    id UUID NOT NULL PRIMARY KEY,
    created_at TIMESTAMP(6) NOT NULL,
    updated_at TIMESTAMP(6) NOT NULL,
    created_by UUID NULL,
    updated_by UUID NULL,
    deleted_at TIMESTAMP(6) NULL,
    deleted_by UUID NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    decision_id VARCHAR(64) NOT NULL,
    flight_id UUID NULL,
    drone_id VARCHAR(100) NOT NULL,
    callsign VARCHAR(100) NULL,
    action_type VARCHAR(50) NULL,
    decision_status VARCHAR(30) NULL,
    instruction_summary VARCHAR(500) NULL,
    reason VARCHAR(500) NULL,
    parameters_json CLOB NULL,
    timestamp_utc TIMESTAMP(6) NULL,
    received_at_utc TIMESTAMP(6) NOT NULL,
    handling_status VARCHAR(30) NOT NULL DEFAULT 'PENDING_ACTION',
    handled_by VARCHAR(100) NULL,
    handled_at_utc TIMESTAMP(6) NULL,
    handling_note VARCHAR(500) NULL,
    CONSTRAINT ux_monitoring_decision_id UNIQUE (decision_id)
);
CREATE INDEX ix_monitoring_decision_received ON monitoring_decisions(is_active, received_at_utc);
CREATE INDEX ix_monitoring_decision_flight ON monitoring_decisions(flight_id);

CREATE TABLE IF NOT EXISTS utm_migrations (migration_id VARCHAR(100) PRIMARY KEY, applied_at TIMESTAMP NOT NULL);

CREATE TABLE vertiports (
    id UUID NOT NULL PRIMARY KEY,
    created_at TIMESTAMP(6) NOT NULL,
    updated_at TIMESTAMP(6) NOT NULL,
    created_by UUID NULL,
    updated_by UUID NULL,
    deleted_at TIMESTAMP(6) NULL,
    deleted_by UUID NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    code VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(160) NOT NULL,
    pad_type VARCHAR(30) NOT NULL DEFAULT 'ROOFTOP_MULTIROTOR',
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    elevation_m DOUBLE PRECISION NOT NULL DEFAULT 0,
    width_m DOUBLE PRECISION NOT NULL DEFAULT 14,
    length_m DOUBLE PRECISION NOT NULL DEFAULT 14,
    yaw_deg DOUBLE PRECISION NOT NULL DEFAULT 0,
    max_uav_weight_kg DOUBLE PRECISION NOT NULL DEFAULT 25,
    capacity INT NOT NULL DEFAULT 2,
    address VARCHAR(255) NULL,
    description VARCHAR(500) NULL,
    approval_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    approval_note VARCHAR(300) NULL,
    approved_by VARCHAR(80) NULL,
    owner_id UUID NULL REFERENCES users(id)
);
