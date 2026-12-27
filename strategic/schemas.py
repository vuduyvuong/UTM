"""Pydantic v2 contract for Khối 3 Strategic 4D Flight Plan Conflict Check & Resolution."""

from __future__ import annotations

from typing import List, Optional
from pydantic import BaseModel, Field


class Waypoint4D(BaseModel):
    seq: int = 0
    name: str = ""
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    altitude: float = Field(default=60.0, ge=0.0, le=500.0)
    time: Optional[str] = None  # ISO-8601 UTC string, auto-interpolated if omitted


class FlightPlan4D(BaseModel):
    flightId: str
    serialNumber: str = ""
    altitudeReference: str = "AGL"
    startTimeUtc: str
    endTimeUtc: str
    cruiseSpeedMps: float = Field(default=12.0, gt=0.5, le=50.0)
    waypoints: List[Waypoint4D] = Field(default_factory=list)


class Geozone4D(BaseModel):
    code: str
    name: str = ""
    zoneType: str = "NFZ"  # NFZ, RESTRICTED, TFR_UVR
    centerLat: float
    centerLng: float
    radiusMeters: float = Field(default=100.0, gt=0.0)
    minAltitudeM: float = 0.0
    maxAltitudeM: float = 500.0


class SafetyConfig4D(BaseModel):
    horizontalSeparationM: float = Field(default=50.0, gt=0.0)
    verticalSeparationM: float = Field(default=20.0, gt=0.0)
    timeBufferSec: int = Field(default=60, ge=0)
    minAllowedAltitudeM: float = Field(default=15.0, ge=0.0)
    maxAllowedAltitudeM: float = Field(default=120.0, gt=10.0)


class StrategicCheckRequest(BaseModel):
    candidatePlan: FlightPlan4D
    existingApprovedPlans: List[FlightPlan4D] = Field(default_factory=list)
    geozones: List[Geozone4D] = Field(default_factory=list)
    safetyConfig: SafetyConfig4D = Field(default_factory=SafetyConfig4D)
    sampleStepSec: float = Field(default=1.0, ge=0.25, le=5.0)


class StrategicConflict(BaseModel):
    type: str  # UAV_4D_CONFLICT | NFZ_BREACH
    withFlightId: Optional[str] = None
    withZoneCode: Optional[str] = None
    conflictTimeUtc: str
    minHorizontalM: float
    minVerticalM: float
    latitude: float
    longitude: float
    altitudeM: float
    message: str


class StrategicSuggestion(BaseModel):
    strategy: str  # DELAY_DEPARTURE | ALTITUDE_SHIFT | COMBINED_DELAY_AND_ALTITUDE
    label: str
    delaySec: int = 0
    altitudeDeltaM: float = 0.0
    resolvedPlan: FlightPlan4D


class StrategicCheckResponse(BaseModel):
    hasConflict: bool
    computeMs: float
    checkedAgainstPlans: int
    checkedAgainstZones: int
    conflicts: List[StrategicConflict] = Field(default_factory=list)
    suggestions: List[StrategicSuggestion] = Field(default_factory=list)
