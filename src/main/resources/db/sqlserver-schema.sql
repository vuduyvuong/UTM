-- Apply ONCE to a new, empty SQL Server database. Existing tables/data are not migrated.

CREATE TABLE dbo.roles (
    id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
    created_at DATETIME2(6) NOT NULL,
    updated_at DATETIME2(6) NOT NULL,
    created_by UNIQUEIDENTIFIER NULL,
    updated_by UNIQUEIDENTIFIER NULL,
    deleted_at DATETIME2(6) NULL,
    deleted_by UNIQUEIDENTIFIER NULL,
    is_active BIT NOT NULL DEFAULT 1,
    code NVARCHAR(50) NOT NULL UNIQUE,
    name NVARCHAR(100) NOT NULL,
    description NVARCHAR(255) NULL,
    is_system BIT NOT NULL DEFAULT 0
);

CREATE TABLE dbo.users (
    id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
    created_at DATETIME2(6) NOT NULL,
    updated_at DATETIME2(6) NOT NULL,
    created_by UNIQUEIDENTIFIER NULL,
    updated_by UNIQUEIDENTIFIER NULL,
    deleted_at DATETIME2(6) NULL,
    deleted_by UNIQUEIDENTIFIER NULL,
    is_active BIT NOT NULL DEFAULT 1,
    role_id UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.roles(id),
    account_type NVARCHAR(20) NOT NULL DEFAULT 'INDIVIDUAL'
        CHECK (account_type IN ('INDIVIDUAL', 'BUSINESS')),
    national_id NVARCHAR(50) NULL,
    company_name NVARCHAR(255) NULL,
    tax_code NVARCHAR(50) NULL,
    representative NVARCHAR(100) NULL,
    address NVARCHAR(255) NULL,
    license_number NVARCHAR(100) NULL,
    username NVARCHAR(50) NOT NULL UNIQUE,
    password_hash NVARCHAR(255) NOT NULL,
    full_name NVARCHAR(100) NOT NULL,
    email NVARCHAR(100) NOT NULL UNIQUE,
    phone NVARCHAR(20) NOT NULL,
    avatar_url NVARCHAR(255) NULL,
    last_login_at DATETIME2(6) NULL,
    is_locked BIT NOT NULL DEFAULT 0,
    login_fail_count INT NOT NULL DEFAULT 0
);

CREATE TABLE dbo.drones (
    id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
    created_at DATETIME2(6) NOT NULL,
    updated_at DATETIME2(6) NOT NULL,
    created_by UNIQUEIDENTIFIER NULL,
    updated_by UNIQUEIDENTIFIER NULL,
    deleted_at DATETIME2(6) NULL,
    deleted_by UNIQUEIDENTIFIER NULL,
    is_active BIT NOT NULL DEFAULT 1,
    owner_id UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.users(id),
    serial_number NVARCHAR(100) NOT NULL UNIQUE,
    model NVARCHAR(100) NOT NULL,
    drone_type NVARCHAR(20) NULL CONSTRAINT ck_drones_type CHECK (drone_type IN ('MULTIROTOR', 'FIXED_WING', 'HYBRID')),
    max_flight_time INT NOT NULL CHECK (max_flight_time > 0),
    max_speed FLOAT NOT NULL CHECK (max_speed > 0)
);

CREATE TABLE dbo.flight_plans (
    id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
    created_at DATETIME2(6) NOT NULL,
    updated_at DATETIME2(6) NOT NULL,
    created_by UNIQUEIDENTIFIER NULL,
    updated_by UNIQUEIDENTIFIER NULL,
    deleted_at DATETIME2(6) NULL,
    deleted_by UNIQUEIDENTIFIER NULL,
    is_active BIT NOT NULL DEFAULT 1,
    drone_id UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.drones(id),
    operator_id UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.users(id),
    start_time DATETIME2(6) NOT NULL,
    end_time DATETIME2(6) NOT NULL,
    trajectory_json NVARCHAR(MAX) NOT NULL,
    submission_id UNIQUEIDENTIFIER NULL,
    uav_count INT NOT NULL DEFAULT 1,
    departure_name NVARCHAR(255) NULL,
    destination_name NVARCHAR(255) NULL,
    altitude_reference NVARCHAR(10) NOT NULL DEFAULT 'AGL',
    reviewed_at DATETIME2(6) NULL,
    reviewed_by UNIQUEIDENTIFIER NULL,
    review_note NVARCHAR(1000) NULL,
    status NVARCHAR(20) NOT NULL DEFAULT 'PENDING',
    CONSTRAINT ck_flight_time CHECK (end_time > start_time),
    CONSTRAINT ck_flight_status CHECK (status IN ('PENDING','APPROVED','REJECTED','ACTIVE','COMPLETED','CANCELLED'))
);

CREATE TABLE dbo.system_logs (
    id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
    created_at DATETIME2(6) NOT NULL,
    updated_at DATETIME2(6) NOT NULL,
    created_by UNIQUEIDENTIFIER NULL,
    updated_by UNIQUEIDENTIFIER NULL,
    deleted_at DATETIME2(6) NULL,
    deleted_by UNIQUEIDENTIFIER NULL,
    is_active BIT NOT NULL DEFAULT 1,
    user_id UNIQUEIDENTIFIER NULL REFERENCES dbo.users(id),
    action_type NVARCHAR(50) NOT NULL,
    details NVARCHAR(MAX) NULL
);

CREATE TABLE dbo.integration_deliveries (
    id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
    created_at DATETIME2(6) NOT NULL,
    updated_at DATETIME2(6) NOT NULL,
    created_by UNIQUEIDENTIFIER NULL,
    updated_by UNIQUEIDENTIFIER NULL,
    deleted_at DATETIME2(6) NULL,
    deleted_by UNIQUEIDENTIFIER NULL,
    is_active BIT NOT NULL DEFAULT 1,
    flight_id UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.flight_plans(id),
    target NVARCHAR(20) NOT NULL,
    event_type NVARCHAR(80) NOT NULL,
    flight_status NVARCHAR(20) NOT NULL,
    status NVARCHAR(30) NOT NULL,
    payload_json NVARCHAR(MAX) NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    last_attempt_at DATETIME2(6) NULL,
    delivered_at DATETIME2(6) NULL,
    last_error NVARCHAR(1000) NULL,
    receipt NVARCHAR(1000) NULL,
    CONSTRAINT ux_delivery_event UNIQUE (flight_id, target, event_type, flight_status)
);

CREATE TABLE dbo.flight_trajectory_snapshots (
    id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
    created_at DATETIME2(6) NOT NULL,
    updated_at DATETIME2(6) NOT NULL,
    created_by UNIQUEIDENTIFIER NULL,
    updated_by UNIQUEIDENTIFIER NULL,
    deleted_at DATETIME2(6) NULL,
    deleted_by UNIQUEIDENTIFIER NULL,
    is_active BIT NOT NULL DEFAULT 1,
    flight_id UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.flight_plans(id),
    drone_id UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.drones(id),
    window_index INT NOT NULL,
    window_start_utc DATETIME2(6) NOT NULL,
    window_end_utc DATETIME2(6) NOT NULL,
    end_latitude FLOAT NULL,
    end_longitude FLOAT NULL,
    end_altitude FLOAT NULL,
    end_heading FLOAT NULL,
    end_speed FLOAT NULL,
    events_json NVARCHAR(MAX) NOT NULL,
    raw_point_count INT NOT NULL DEFAULT 0,
    retained_point_count INT NOT NULL DEFAULT 0,
    flush_reason NVARCHAR(30) NOT NULL DEFAULT 'PERIODIC',
    CONSTRAINT ux_snapshot_flight_window UNIQUE (flight_id, window_index)
);

CREATE TABLE dbo.geozones (
    id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
    created_at DATETIME2(6) NOT NULL,
    updated_at DATETIME2(6) NOT NULL,
    created_by UNIQUEIDENTIFIER NULL,
    updated_by UNIQUEIDENTIFIER NULL,
    deleted_at DATETIME2(6) NULL,
    deleted_by UNIQUEIDENTIFIER NULL,
    is_active BIT NOT NULL DEFAULT 1,
    user_id UNIQUEIDENTIFIER NULL REFERENCES dbo.users(id),
    code NVARCHAR(50) NOT NULL UNIQUE,
    name NVARCHAR(150) NOT NULL,
    zone_type NVARCHAR(30) NOT NULL,
    category NVARCHAR(20) NOT NULL,
    center_lat FLOAT NOT NULL,
    center_lng FLOAT NOT NULL,
    radius_meters FLOAT NOT NULL,
    min_altitude_m FLOAT NOT NULL,
    max_altitude_m FLOAT NOT NULL DEFAULT 120.0,
    effective_from DATETIME2(6) NULL,
    effective_to DATETIME2(6) NULL,
    description NVARCHAR(500) NULL
);

CREATE TABLE dbo.safety_configs (
    id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
    created_at DATETIME2(6) NOT NULL,
    updated_at DATETIME2(6) NOT NULL,
    created_by UNIQUEIDENTIFIER NULL,
    updated_by UNIQUEIDENTIFIER NULL,
    deleted_at DATETIME2(6) NULL,
    deleted_by UNIQUEIDENTIFIER NULL,
    is_active BIT NOT NULL DEFAULT 1,
    user_id UNIQUEIDENTIFIER NULL REFERENCES dbo.users(id),
    code NVARCHAR(50) NOT NULL UNIQUE,
    name NVARCHAR(150) NOT NULL,
    horizontal_separation_m FLOAT NOT NULL DEFAULT 50.0,
    vertical_separation_m FLOAT NOT NULL DEFAULT 20.0,
    time_buffer_sec INT NOT NULL DEFAULT 60,
    max_allowed_altitude_m FLOAT NOT NULL DEFAULT 120.0,
    auto_approve_max_altitude_m FLOAT NOT NULL DEFAULT 50.0,
    allow_auto_approve_green_zone BIT NOT NULL DEFAULT 1,
    require_cert_for_restricted BIT NOT NULL DEFAULT 1,
    description NVARCHAR(500) NULL
);

CREATE TABLE dbo.crew_members (
    id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
    created_at DATETIME2(6) NOT NULL,
    updated_at DATETIME2(6) NOT NULL,
    created_by UNIQUEIDENTIFIER NULL,
    updated_by UNIQUEIDENTIFIER NULL,
    deleted_at DATETIME2(6) NULL,
    deleted_by UNIQUEIDENTIFIER NULL,
    is_active BIT NOT NULL DEFAULT 1,
    operator_id UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.users(id),
    full_name NVARCHAR(100) NOT NULL,
    phone NVARCHAR(20) NULL,
    email NVARCHAR(100) NULL,
    identity_number NVARCHAR(50) NULL,
    certificate_code NVARCHAR(100) NULL,
    certificate_type NVARCHAR(50) NULL,
    certificate_expiry DATE NULL,
    verification_status NVARCHAR(20) NULL DEFAULT 'PENDING',
    verified_at DATETIME2(6) NULL,
    verified_by UNIQUEIDENTIFIER NULL,
    verification_note NVARCHAR(500) NULL,
    delete_requested BIT NULL DEFAULT 0,
    delete_requested_at DATETIME2(6) NULL,
    delete_requested_by UNIQUEIDENTIFIER NULL,
    delete_request_reason NVARCHAR(500) NULL,
    restore_requested BIT NULL DEFAULT 0,
    restore_requested_at DATETIME2(6) NULL,
    restore_requested_by UNIQUEIDENTIFIER NULL,
    restore_request_reason NVARCHAR(500) NULL
);

CREATE INDEX ix_delivery_status ON dbo.integration_deliveries(status, created_at);
CREATE INDEX ix_snapshot_flight_window ON dbo.flight_trajectory_snapshots(flight_id, window_index);
CREATE INDEX ix_drones_owner ON dbo.drones(owner_id, is_active);
CREATE UNIQUE INDEX ux_users_tax_code ON dbo.users(tax_code) WHERE tax_code IS NOT NULL;
CREATE INDEX ix_flights_operator ON dbo.flight_plans(operator_id, is_active, created_at);
CREATE INDEX ix_flights_drone ON dbo.flight_plans(drone_id, status);
CREATE INDEX ix_flights_status ON dbo.flight_plans(status, is_active);
CREATE INDEX ix_logs_user ON dbo.system_logs(user_id, created_at);
CREATE INDEX ix_logs_action ON dbo.system_logs(action_type, created_at);
CREATE INDEX ix_geozones_active ON dbo.geozones(is_active, zone_type, category);
CREATE INDEX ix_safety_configs_active ON dbo.safety_configs(is_active, code);
CREATE INDEX ix_crew_operator ON dbo.crew_members(operator_id, is_active);

CREATE TABLE dbo.monitoring_decisions (
    id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
    created_at DATETIME2(6) NOT NULL,
    updated_at DATETIME2(6) NOT NULL,
    created_by UNIQUEIDENTIFIER NULL,
    updated_by UNIQUEIDENTIFIER NULL,
    deleted_at DATETIME2(6) NULL,
    deleted_by UNIQUEIDENTIFIER NULL,
    is_active BIT NOT NULL DEFAULT 1,
    decision_id NVARCHAR(64) NOT NULL,
    flight_id UNIQUEIDENTIFIER NULL,
    drone_id NVARCHAR(100) NOT NULL,
    callsign NVARCHAR(100) NULL,
    action_type NVARCHAR(50) NULL,
    decision_status NVARCHAR(30) NULL,
    instruction_summary NVARCHAR(500) NULL,
    reason NVARCHAR(500) NULL,
    parameters_json NVARCHAR(MAX) NULL,
    timestamp_utc DATETIME2(6) NULL,
    received_at_utc DATETIME2(6) NOT NULL,
    handling_status NVARCHAR(30) NOT NULL DEFAULT 'PENDING_ACTION',
    handled_by NVARCHAR(100) NULL,
    handled_at_utc DATETIME2(6) NULL,
    handling_note NVARCHAR(500) NULL,
    CONSTRAINT ux_monitoring_decision_id UNIQUE (decision_id)
);
CREATE INDEX ix_monitoring_decision_received ON dbo.monitoring_decisions(is_active, received_at_utc);
CREATE INDEX ix_monitoring_decision_flight ON dbo.monitoring_decisions(flight_id);

IF OBJECT_ID('dbo.utm_migrations', 'U') IS NULL
    CREATE TABLE dbo.utm_migrations (migration_id VARCHAR(100) NOT NULL PRIMARY KEY, applied_at DATETIME2(6) NOT NULL);

CREATE TABLE vertiports (
    id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY,
    created_at DATETIME2(6) NOT NULL,
    updated_at DATETIME2(6) NOT NULL,
    created_by UNIQUEIDENTIFIER NULL,
    updated_by UNIQUEIDENTIFIER NULL,
    deleted_at DATETIME2(6) NULL,
    deleted_by UNIQUEIDENTIFIER NULL,
    is_active BIT NOT NULL DEFAULT 1,
    code NVARCHAR(50) NOT NULL UNIQUE,
    name NVARCHAR(160) NOT NULL,
    pad_type NVARCHAR(30) NOT NULL DEFAULT 'ROOFTOP_MULTIROTOR',
    latitude FLOAT NOT NULL,
    longitude FLOAT NOT NULL,
    elevation_m FLOAT NOT NULL DEFAULT 0,
    width_m FLOAT NOT NULL DEFAULT 14,
    length_m FLOAT NOT NULL DEFAULT 14,
    yaw_deg FLOAT NOT NULL DEFAULT 0,
    max_uav_weight_kg FLOAT NOT NULL DEFAULT 25,
    capacity INT NOT NULL DEFAULT 2,
    address NVARCHAR(255) NULL,
    description NVARCHAR(500) NULL,
    approval_status NVARCHAR(20) NOT NULL DEFAULT 'PENDING',
    approval_note NVARCHAR(300) NULL,
    approved_by NVARCHAR(80) NULL,
    owner_id UNIQUEIDENTIFIER NULL REFERENCES users(id)
);
