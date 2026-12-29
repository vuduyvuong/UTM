export type UserRole = 'ADMIN' | 'MANAGER' | 'OPERATOR' | string
export type AccountType = 'INDIVIDUAL' | 'BUSINESS'

export type TabId =
  | 'drones'
  | 'crew'
  | 'flights'
  | 'vertiports'
  | 'geozones'
  | 'safety'
  | 'monitoring'
  | 'recall'
  | 'users'
  | 'roles'
  | 'logs'
  | 'integrations'
  | 'profile'

export interface VertiportRow {
  id: string
  code: string
  name: string
  padType: 'ROOFTOP_MULTIROTOR' | 'GROUND_FIXED_WING' | 'VTOL_HYBRID' | string
  latitude: number
  longitude: number
  elevationM: number
  widthM: number
  lengthM: number
  yawDeg: number
  maxUavWeightKg: number
  capacity: number
  address?: string
  description?: string
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | string
  approvalNote?: string
  approvedBy?: string
  ownerUsername?: string
  ownerFullName?: string
  createdAt?: string
}

export interface RecallTrajectoryEvent {
  eventType: string
  latitude: number
  longitude: number
  altitude?: number | null
  heading?: number | null
  speed?: number | null
  timestampUtc: string
}

export interface RecallTrajectorySnapshot {
  windowIndex: number
  flushReason: string
  windowStartUtc: string
  windowEndUtc: string
  rawPointCount: number
  retainedPointCount: number
  events?: RecallTrajectoryEvent[]
}

export interface TrajectoryHistoryResponse {
  flightId?: string
  serialNumber?: string
  departureName?: string
  destinationName?: string
  status?: string
  snapshotCount: number
  totalRawPoints: number
  totalRetainedPoints: number
  compressionRatioPercent: number
  plannedWaypoints?: Array<{ latitude: number; longitude: number; altitude?: number; time?: string }>
  snapshots?: RecallTrajectorySnapshot[]
}

export interface RoleSummary {
  id: string
  code: string
  name: string
  description?: string
  isSystem?: boolean
  isActive?: boolean
  deletedAt?: string | null
}

export interface UserAccount {
  id: string
  username: string
  fullName: string
  displayName?: string
  email: string
  phone?: string
  address?: string
  avatarUrl?: string
  role: UserRole
  accountType: AccountType
  nationalId?: string
  companyName?: string
  taxCode?: string
  representative?: string
  licenseNumber?: string
  deleteRequested?: boolean
  deleteRequestReason?: string
}

export interface UserRow {
  id: string
  username: string
  fullName: string
  email: string
  phone?: string
  address?: string
  avatarUrl?: string
  accountType: AccountType
  companyName?: string
  taxCode?: string
  role: { id: string; code: string; name: string }
  isLocked: boolean
  isActive: boolean
  deletedAt?: string | null
  deleteRequested?: boolean
  deleteRequestReason?: string
}

export interface Drone {
  id: string
  serialNumber: string
  droneType: 'MULTIROTOR' | 'FIXED_WING' | 'HYBRID' | string
  model: string
  maxFlightTime: number
  maxSpeed: number
  uvin?: string
  registrationStatus?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVOKED' | string
  reviewNote?: string
  owner: {
    id: string
    fullName?: string
    companyName?: string
  }
  isActive: boolean
  deletedAt?: string | null
  deleteRequested?: boolean
  deleteRequestReason?: string
  restoreRequested?: boolean
  restoreRequestReason?: string
}

export interface CrewMember {
  id: string
  operatorId?: string
  operatorName?: string
  fullName: string
  phone?: string
  email?: string
  identityNumber?: string
  certificateCode?: string
  certificateType?: 'RPIC' | 'VLOS' | 'BVLOS' | 'NIGHT_OPS' | 'HEAVY_UAV' | string
  certificateExpiry?: string
  verificationStatus?: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'REVOKED' | string
  verificationNote?: string
  isActive: boolean
  deletedAt?: string | null
  deleteRequested?: boolean
  deleteRequestReason?: string
  restoreRequested?: boolean
  restoreRequestReason?: string
}

export interface Waypoint {
  latitude: number
  longitude: number
  altitude: number
  time: string
}

export interface FlightPlan {
  id: string
  drone: {
    id: string
    serialNumber: string
    maxSpeed?: number
  }
  operator: {
    id: string
    fullName?: string
    companyName?: string
  }
  crewMemberId?: string
  crewMemberName?: string
  assignedCertificateCode?: string
  assignedCertificateType?: string
  submissionId?: string
  uavCount?: number
  departureName?: string
  destinationName?: string
  startTime: string
  endTime: string
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED' | string
  trajectoryJson: string
  altitudeReference?: string
  reviewedAt?: string
  reviewedBy?: string
  reviewNote?: string
  isActive: boolean
  deletedAt?: string | null
}

export interface Geozone {
  id: string
  code: string
  name: string
  zoneType: 'NFZ' | 'RESTRICTED' | 'TFR_UVR' | string
  category: 'STATIC' | 'DYNAMIC' | string
  centerLat: number
  centerLng: number
  radiusMeters: number
  minAltitudeM: number
  maxAltitudeM: number
  description?: string
  effectiveFrom?: string | null
  effectiveTo?: string | null
  isActive: boolean
  deletedAt?: string | null
}

export interface SafetyConfig {
  id: string
  code: string
  name: string
  horizontalSeparationM: number
  verticalSeparationM: number
  timeBufferSec: number
  maxAllowedAltitudeM: number
  autoApproveMaxAltitudeM: number
  allowAutoApproveGreenZone: boolean
  requireCertForRestricted: boolean
  description?: string
  isActive: boolean
  deletedAt?: string | null
}

export interface AuditLog {
  id: string
  createdAt: string
  user?: { username?: string } | null
  actionType: string
  details: string
  ipAddress?: string | null
  targetType?: string | null
  targetLabel?: string | null
  beforePayload?: string | null
  afterPayload?: string | null
}

export interface IntegrationDelivery {
  id: string
  createdAt: string
  target: 'SIMULATION' | 'MONITORING' | string
  eventType: string
  flightId: string
  status: 'PENDING' | 'MOCK_DELIVERED' | 'DELIVERED' | 'SUPERSEDED' | 'FAILED' | string
  attempts: number
  deliveredAt?: string
  lastError?: string
  receipt?: string
  payloadJson: string
}

export interface DashboardSummary {
  activeGeozones?: number
  dynamicGeozones?: number
  activeSafetyConfigs?: number
  totalFlights?: number
  activeFlights?: number
  approvedFlights?: number
  pendingFlights?: number
  totalLogs?: number
  totalDrones?: number
  pendingDrones?: number
  activeUsers?: number
  totalRoles?: number
}

export interface LogSummary {
  totalLogs?: number
  byAction?: Record<string, number>
}

export interface MonitoringFeed {
  activeUavs?: Array<{
    droneId: string
    callsign?: string
    flightId?: string
    receivedAtUtc?: string
    currentPosition?: {
      latitude?: number
      longitude?: number
      altitudeM?: number
      altitudeReference?: string
      groundSpeedMps?: number
      headingDeg?: number
    }
    predictedNextPosition?: {
      latitude: number
      longitude: number
      altitudeM?: number
      lookaheadSec?: number
    } | null
    routeProgress?: {
      progressPercent?: number
      currentLegLabel?: string
      withinCorridor?: boolean
      horizontalDeviationM?: number
      verticalDeviationM?: number
    }
    linkQuality?: {
      latencyMs?: number
      freshness?: string
    }
  }>
  recentDecisions?: Array<{
    decisionId?: string
    timestampUtc?: string
    receivedAtUtc?: string
    droneId: string
    flightId?: string
    flightStatus?: string
    actionType?: string
    decisionStatus?: string
    instructionSummary?: string
    reason?: string
    handlingStatus?: string
    handledBy?: string
    handledAtUtc?: string
    handlingNote?: string
  }>
  totalProgressReceived?: number
  totalDecisionsReceived?: number
}

export interface PageResponse<T> {
  content: T[]
  page: number
  totalPages: number
  totalElements: number
}
