import { getAdminSessionToken } from "./adminSecurity";
import { supabaseUrl } from "./supabase";
import { confirmAction } from "./confirmAction";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import cvSummaryWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { getRecruitingPerformaCvBlob } from "./performaIntegration";
import RecruitingCvMobilePreview from "./RecruitingCvMobilePreview";
import React, { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";

declare global {
  interface Window {
    AndroidContacts?: {
      addContact: (payload: string) => void;
    };
  }
}

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { getRecruitingContext, type RecruitingContext } from "./recruitingClient";
import { listRecruitingPerformaCvs, getRecruitingPerformaCvUrl, type PerformaCvRecord } from "./performaIntegration";
import { ITALIAN_REGIONS, normalizeItalianRegion } from "./recruitingData";
import { italianProvinceFullName } from "./italianProvinces";
import RecruitingManagement from "./RecruitingManagement";
import RecruitingTodos, { type TodoDraft } from "./RecruitingTodos";
import {
  deleteGoogleCalendarEvent,
  listWritableGoogleCalendars, createManualGoogleEvent, updateManualGoogleEvent, type WritableGoogleCalendar,
  disconnectGoogleCalendar,
  getGoogleCalendarStatus,
  listGoogleCalendarEvents,
  startGoogleCalendarConnection,
  syncAllGoogleCalendarEvents,
  syncGoogleCalendarEvent,
  type GoogleCalendarExternalEvent,
} from "./googleCalendar";
import {
  getRecruitingCrmStatus,
  saveRecruitingCrmCredentials,
  syncRecruitingCrmNow,
  testRecruitingCrmConnection,
  type RecruitingCrmStatus,
} from "./crmIntegration";
import {
  disconnectRecruitingPerforma,
  getRecruitingPerformaStatus,
  saveRecruitingPerformaPassword,
  saveRecruitingPerformaTokens,
  syncRecruitingPerformaNow,
  type RecruitingPerformaStatus,
} from "./performaIntegration";

const ITALY_REGIONS_GEOJSON_URL = "/italy-regions.geojson";
const ITALY_PROVINCES_GEOJSON_URL =
  "https://raw.githubusercontent.com/GeoGuess/GeoGuess-Maps/main/public/geojson/areas/italy_provinces.geojson";

function provinceFillColor(feature: any) {
  const numericCode = Number(
    feature?.properties?.prov_istat_code_num ||
      feature?.properties?.prov_istat_code ||
      0
  );
  const name = String(feature?.properties?.prov_name || "");
  const fallbackHash = Math.abs(
    name
      .split("")
      .reduce(
        (acc: number, char: string) =>
          ((acc << 5) - acc + char.charCodeAt(0)) | 0,
        0
      )
  );
  const seed =
    Number.isFinite(numericCode) && numericCode > 0
      ? numericCode
      : fallbackHash;
  const hue = (seed * 47) % 360;
  return `hsl(${hue} 72% 79%)`;
}

const ITALY_MAJOR_CITIES: Array<{
  name: string;
  region: string;
  lat: number;
  lng: number;
  primary?: boolean;
}> = [
  { name: "Torino", region: "Piemonte", lat: 45.0703, lng: 7.6869, primary: true },
  { name: "Novara", region: "Piemonte", lat: 45.4469, lng: 8.6212 },
  { name: "Cuneo", region: "Piemonte", lat: 44.3845, lng: 7.5427 },
  { name: "Aosta", region: "Valle d'Aosta", lat: 45.737, lng: 7.3201, primary: true },
  { name: "Milano", region: "Lombardia", lat: 45.4642, lng: 9.19, primary: true },
  { name: "Brescia", region: "Lombardia", lat: 45.5416, lng: 10.2118, primary: true },
  { name: "Bergamo", region: "Lombardia", lat: 45.6983, lng: 9.6773 },
  { name: "Monza", region: "Lombardia", lat: 45.5845, lng: 9.2744 },
  { name: "Trento", region: "Trentino-Alto Adige", lat: 46.0748, lng: 11.1217, primary: true },
  { name: "Bolzano", region: "Trentino-Alto Adige", lat: 46.4983, lng: 11.3548, primary: true },
  { name: "Venezia", region: "Veneto", lat: 45.4408, lng: 12.3155, primary: true },
  { name: "Verona", region: "Veneto", lat: 45.4384, lng: 10.9916, primary: true },
  { name: "Padova", region: "Veneto", lat: 45.4064, lng: 11.8768 },
  { name: "Trieste", region: "Friuli-Venezia Giulia", lat: 45.6495, lng: 13.7768, primary: true },
  { name: "Udine", region: "Friuli-Venezia Giulia", lat: 46.0711, lng: 13.2346, primary: true },
  { name: "Genova", region: "Liguria", lat: 44.4056, lng: 8.9463, primary: true },
  { name: "La Spezia", region: "Liguria", lat: 44.1025, lng: 9.8241, primary: true },
  { name: "Bologna", region: "Emilia-Romagna", lat: 44.4949, lng: 11.3426, primary: true },
  { name: "Parma", region: "Emilia-Romagna", lat: 44.8015, lng: 10.3279, primary: true },
  { name: "Rimini", region: "Emilia-Romagna", lat: 44.0678, lng: 12.5695 },
  { name: "Firenze", region: "Toscana", lat: 43.7696, lng: 11.2558, primary: true },
  { name: "Pisa", region: "Toscana", lat: 43.7228, lng: 10.4017, primary: true },
  { name: "Siena", region: "Toscana", lat: 43.3188, lng: 11.3308 },
  { name: "Perugia", region: "Umbria", lat: 43.1107, lng: 12.3908, primary: true },
  { name: "Terni", region: "Umbria", lat: 42.5636, lng: 12.6427, primary: true },
  { name: "Foligno", region: "Umbria", lat: 42.9547, lng: 12.7022 },
  { name: "Ancona", region: "Marche", lat: 43.6158, lng: 13.5189, primary: true },
  { name: "Pesaro", region: "Marche", lat: 43.9125, lng: 12.9155, primary: true },
  { name: "Roma", region: "Lazio", lat: 41.9028, lng: 12.4964, primary: true },
  { name: "Latina", region: "Lazio", lat: 41.4676, lng: 12.9037, primary: true },
  { name: "L'Aquila", region: "Abruzzo", lat: 42.3498, lng: 13.3995, primary: true },
  { name: "Pescara", region: "Abruzzo", lat: 42.4618, lng: 14.2161, primary: true },
  { name: "Campobasso", region: "Molise", lat: 41.5603, lng: 14.6627, primary: true },
  { name: "Isernia", region: "Molise", lat: 41.596, lng: 14.2332, primary: true },
  { name: "Napoli", region: "Campania", lat: 40.8518, lng: 14.2681, primary: true },
  { name: "Salerno", region: "Campania", lat: 40.6824, lng: 14.7681, primary: true },
  { name: "Bari", region: "Puglia", lat: 41.1171, lng: 16.8719, primary: true },
  { name: "Lecce", region: "Puglia", lat: 40.3515, lng: 18.175, primary: true },
  { name: "Taranto", region: "Puglia", lat: 40.4644, lng: 17.247, primary: true },
  { name: "Potenza", region: "Basilicata", lat: 40.6404, lng: 15.8056, primary: true },
  { name: "Matera", region: "Basilicata", lat: 40.6664, lng: 16.6043, primary: true },
  { name: "Catanzaro", region: "Calabria", lat: 38.9098, lng: 16.5877, primary: true },
  { name: "Reggio Calabria", region: "Calabria", lat: 38.1113, lng: 15.6473, primary: true },
  { name: "Palermo", region: "Sicilia", lat: 38.1157, lng: 13.3615, primary: true },
  { name: "Catania", region: "Sicilia", lat: 37.5079, lng: 15.083, primary: true },
  { name: "Messina", region: "Sicilia", lat: 38.1938, lng: 15.554, primary: true },
  { name: "Cagliari", region: "Sardegna", lat: 39.2238, lng: 9.1217, primary: true },
  { name: "Sassari", region: "Sardegna", lat: 40.7259, lng: 8.5557, primary: true },
];

type CandidateStatus = string;

type Candidate = {
  id: string;
  contactScope: "internal" | "external";
  fullName: string;
  operationalZone: string;
  sectorEnergy: boolean;
  sectorOther: string;
  phone: string;
  email: string;
  companyName: string;
  referrer: string;
  createdAt: string;
  updatedAt: string;
  status: CandidateStatus;
  forwardedTo: string;
  provinceCode: string;
  region: string;
  latitude: number | null;
  longitude: number | null;
  waitingRoomNew: boolean;
  isFavorite: boolean;
  isHighlighted?: boolean;
  missedCall?: boolean;
  callbackRequestedAt?: string | null;
  contactMood?: "none" | "happy" | "sad";
};

type ContactNote = {
  id: string;
  candidateId: string;
  noteDate: string;
  noteText: string;
  calledByMe: boolean;
  hrSyncPending: boolean;
  createdAt: string;
};

type HrStatusSyncItem = {
  id: string;
  candidateId: string;
  previousStatus: CandidateStatus;
  newStatus: CandidateStatus;
  createdAt: string;
};

type HrIncomingNote = {
  id: string;
  noteDate: string;
  noteText: string;
  createdAt: string;
};

type HrIncomingCandidate = {
  id: string;
  sourceSystem: string;
  sourceCandidateId: string;
  fullName: string;
  operationalZone: string;
  provinceCode: string;
  region: string;
  phone: string;
  email: string;
  sectorEnergy: boolean;
  sectorOther: string;
  companyName: string;
  sourceStatus: string;
  sourceUpdatedAt: string;
  receivedAt: string;
  notes: HrIncomingNote[];
};

type EventType = "CHIAMARE" | "APPUNTAMENTO_ZONA" | "APPUNTAMENTO_SEDE" | "VIDEOCALL" | "ALTRO";

type RecruitingEvent = {
  id: string;
  candidateId: string | null;
  eventDate: string;
  eventTime: string;
  reminderMinutes: number;
  eventType: EventType;
  customType: string;
  notes: string;
  completed: boolean;
  sourceType: string;
  sourceExternalId: string;
  sourceExternalCalendarId: string;
};

type CrmCalendarEvent = {
  id: string;
  crmEventId: string;
  title: string;
  notes: string;
  clientName: string;
  assignedTo: string;
  crmColor: string;
  causeCode: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  active: boolean;
};

type Macroarea = {
  id: string;
  name: string;
  regions: string[];
};

type ActiveAgent = {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  zone: string;
  region: string;
  dmReference: string;
  createdAt: string;
  latitude: number | null;
  longitude: number | null;
};

type CandidateMapPoint = {
  candidateId: string;
  fullName: string;
  phone: string;
  email: string;
  zone: string;
  region: string;
  status: CandidateStatus;
  latitude: number;
  longitude: number;
};

const EVENT_LABELS: Record<EventType, string> = {
  CHIAMARE: "CHIAMARE",
  APPUNTAMENTO_ZONA: "APP. IN ZONA",
  APPUNTAMENTO_SEDE: "APP. IN SEDE",
  VIDEOCALL: "VIDEOCALL",
  ALTRO: "ALTRO",
};

const EVENT_COLORS: Record<
  EventType,
  { background: string; color: string; border: string }
> = {
  CHIAMARE: {
    background: "#dbeafe",
    color: "#1d4ed8",
    border: "#60a5fa",
  },
  APPUNTAMENTO_ZONA: {
    background: "#ffedd5",
    color: "#c2410c",
    border: "#fb923c",
  },
  APPUNTAMENTO_SEDE: {
    background: "#f3e8ff",
    color: "#7e22ce",
    border: "#c084fc",
  },
  VIDEOCALL: {
    background: "#dcfce7",
    color: "#15803d",
    border: "#4ade80",
  },
  ALTRO: {
    background: "#e2e8f0",
    color: "#334155",
    border: "#94a3b8",
  },
};

const CANDIDATE_STATUS: Record<
  string,
  { label: string; background: string; color: string; border: string }
> = {
  CHIAMATO: {
    label: "CHIAMATO",
    background: "#ede9fe",
    color: "#6d28d9",
    border: "#8b5cf6",
  },
  DA_CHIAMARE: {
    label: "DA CHIAMARE",
    background: "#fef9c3",
    color: "#854d0e",
    border: "#facc15",
  },
  CHIAMATO_RICHIAMARE_PRIMA_CHIACCHIERATA: {
    label: "CHIAMATO MA RICHIAMARE PER LA PRIMA CHIACCHIERATA",
    background: "#ffedd5",
    color: "#c2410c",
    border: "#fb923c",
  },
  INVIATO_MANDATO: {
    label: "INVIATO MANDATO",
    background: "#dbeafe",
    color: "#1d4ed8",
    border: "#60a5fa",
  },
  FISSATO_APPUNTAMENTO: {
    label: "FISSATO APPUNTAMENTO",
    background: "#ffedd5",
    color: "#c2410c",
    border: "#fb923c",
  },
  FISSATA_VIDEOCALL: {
    label: "FISSATA VIDEOCALL",
    background: "#dcfce7",
    color: "#15803d",
    border: "#4ade80",
  },
  FIRMATO_MANDATO: {
    label: "FIRMATO MANDATO",
    background: "#bbf7d0",
    color: "#166534",
    border: "#22c55e",
  },
  INOLTRATO_A: {
    label: "INOLTRATO A",
    background: "#e0e7ff",
    color: "#4338ca",
    border: "#818cf8",
  },
  KO: {
    label: "KO",
    background: "#fee2e2",
    color: "#b91c1c",
    border: "#f87171",
  },
  DA_RISENTIRE: {
    label: "DA RISENTIRE PIÙ AVANTI",
    background: "#ccfbf1",
    color: "#0f766e",
    border: "#2dd4bf",
  },
};

const CANDIDATE_STATUS_OPTIONS = Object.entries(CANDIDATE_STATUS) as Array<
  [string, { label: string; background: string; color: string; border: string }]
>;

type RecruitingStatusRow = {
  code: string;
  label: string;
  colorKey: string;
  sortOrder: number;
};

const STATUS_COLOR_PALETTE = [
  { key: "purple", name: "Viola", background: "#ede9fe", color: "#6d28d9", border: "#8b5cf6" },
  { key: "yellow", name: "Giallo", background: "#fef9c3", color: "#854d0e", border: "#facc15" },
  { key: "blue", name: "Blu", background: "#dbeafe", color: "#1d4ed8", border: "#60a5fa" },
  { key: "orange", name: "Arancione", background: "#ffedd5", color: "#c2410c", border: "#fb923c" },
  { key: "green", name: "Verde", background: "#dcfce7", color: "#15803d", border: "#4ade80" },
  { key: "emerald", name: "Smeraldo", background: "#d1fae5", color: "#047857", border: "#34d399" },
  { key: "indigo", name: "Indaco", background: "#e0e7ff", color: "#4338ca", border: "#818cf8" },
  { key: "red", name: "Rosso", background: "#fee2e2", color: "#b91c1c", border: "#f87171" },
  { key: "teal", name: "Turchese", background: "#ccfbf1", color: "#0f766e", border: "#2dd4bf" },
  { key: "cyan", name: "Ciano", background: "#cffafe", color: "#0e7490", border: "#22d3ee" },
  { key: "sky", name: "Azzurro", background: "#e0f2fe", color: "#0369a1", border: "#38bdf8" },
  { key: "lime", name: "Lime", background: "#ecfccb", color: "#4d7c0f", border: "#a3e635" },
  { key: "amber", name: "Ambra", background: "#fef3c7", color: "#92400e", border: "#f59e0b" },
  { key: "rose", name: "Rosa", background: "#ffe4e6", color: "#be123c", border: "#fb7185" },
  { key: "pink", name: "Pink", background: "#fce7f3", color: "#be185d", border: "#f472b6" },
  { key: "fuchsia", name: "Fucsia", background: "#fae8ff", color: "#a21caf", border: "#e879f9" },
  { key: "violet", name: "Violetto", background: "#f3e8ff", color: "#7e22ce", border: "#c084fc" },
  { key: "slate", name: "Ardesia", background: "#e2e8f0", color: "#334155", border: "#94a3b8" },
  { key: "stone", name: "Pietra", background: "#e7e5e4", color: "#44403c", border: "#a8a29e" },
  { key: "gray", name: "Grigio", background: "#f3f4f6", color: "#374151", border: "#9ca3af" },
  { key: "navy", name: "Blu notte", background: "#dbeafe", color: "#172554", border: "#1e3a8a" },
  { key: "royal", name: "Blu reale", background: "#eef2ff", color: "#312e81", border: "#4f46e5" },
  { key: "mint", name: "Menta", background: "#ecfdf5", color: "#065f46", border: "#10b981" },
  { key: "forest", name: "Verde bosco", background: "#dcfce7", color: "#14532d", border: "#15803d" },
  { key: "olive", name: "Oliva", background: "#f7fee7", color: "#365314", border: "#65a30d" },
  { key: "gold", name: "Oro", background: "#fefce8", color: "#713f12", border: "#ca8a04" },
  { key: "brown", name: "Marrone", background: "#f5ebe0", color: "#78350f", border: "#92400e" },
  { key: "coral", name: "Corallo", background: "#fff1f2", color: "#9f1239", border: "#fb7185" },
  { key: "salmon", name: "Salmone", background: "#fff7ed", color: "#9a3412", border: "#f97316" },
  { key: "magenta", name: "Magenta", background: "#fdf4ff", color: "#86198f", border: "#c026d3" },
  { key: "black", name: "Nero", background: "#f1f5f9", color: "#0f172a", border: "#0f172a" },
  { key: "white", name: "Bianco", background: "#ffffff", color: "#0f172a", border: "#cbd5e1" },
] as const;

const DEFAULT_STATUS_COLOR_KEY: Record<string, string> = {
  CHIAMATO: "purple",
  DA_CHIAMARE: "yellow",
  CHIAMATO_RICHIAMARE_PRIMA_CHIACCHIERATA: "orange",
  INVIATO_MANDATO: "blue",
  FISSATO_APPUNTAMENTO: "orange",
  FISSATA_VIDEOCALL: "green",
  FIRMATO_MANDATO: "emerald",
  INOLTRATO_A: "indigo",
  KO: "red",
  DA_RISENTIRE: "teal",
};

function statusPaletteByKey(key: string) {
  return (
    STATUS_COLOR_PALETTE.find((item) => item.key === key) ||
    STATUS_COLOR_PALETTE.find((item) => item.key === "slate")!
  );
}

function StatusColorPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fill,minmax(104px,1fr))",
        gap: 6,
      }}
    >
      {STATUS_COLOR_PALETTE.map((item) => {
        const selected = item.key === value;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => onChange(item.key)}
            title={item.name}
            style={{
              border: `${selected ? 3 : 2}px solid ${item.border}`,
              background: item.background,
              color: item.color,
              borderRadius: 9,
              padding: "7px 8px",
              fontSize: 11,
              fontWeight: 900,
              cursor: "pointer",
              boxShadow: selected
                ? "0 0 0 2px rgba(15,23,42,.14)"
                : "none",
              minHeight: 36,
            }}
          >
            {selected ? "✓ " : ""}
            {item.name}
          </button>
        );
      })}
    </div>
  );
}

function normalizeStatusCode(value: string) {
  const normalized = String(value || "")
    .trim()
    .toLocaleUpperCase("it")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  return normalized || "STATO";
}
const PROVINCE_REGION_BY_CODE: Record<string, string> = {
  AQ: "Abruzzo", CH: "Abruzzo", PE: "Abruzzo", TE: "Abruzzo",
  MT: "Basilicata", PZ: "Basilicata",
  CZ: "Calabria", CS: "Calabria", KR: "Calabria", RC: "Calabria", VV: "Calabria",
  AV: "Campania", BN: "Campania", CE: "Campania", NA: "Campania", SA: "Campania",
  BO: "Emilia-Romagna", FC: "Emilia-Romagna", FE: "Emilia-Romagna", MO: "Emilia-Romagna",
  PR: "Emilia-Romagna", PC: "Emilia-Romagna", RA: "Emilia-Romagna", RE: "Emilia-Romagna",
  RN: "Emilia-Romagna",
  GO: "Friuli-Venezia Giulia", PN: "Friuli-Venezia Giulia", TS: "Friuli-Venezia Giulia",
  UD: "Friuli-Venezia Giulia",
  FR: "Lazio", LT: "Lazio", RI: "Lazio", RM: "Lazio", VT: "Lazio",
  GE: "Liguria", IM: "Liguria", SP: "Liguria", SV: "Liguria",
  BG: "Lombardia", BS: "Lombardia", CO: "Lombardia", CR: "Lombardia", LC: "Lombardia",
  LO: "Lombardia", MN: "Lombardia", MI: "Lombardia", MB: "Lombardia", PV: "Lombardia",
  SO: "Lombardia", VA: "Lombardia",
  AN: "Marche", AP: "Marche", FM: "Marche", MC: "Marche", PU: "Marche",
  CB: "Molise", IS: "Molise",
  AL: "Piemonte", AT: "Piemonte", BI: "Piemonte", CN: "Piemonte", NO: "Piemonte",
  TO: "Piemonte", VB: "Piemonte", VC: "Piemonte",
  BA: "Puglia", BT: "Puglia", BR: "Puglia", FG: "Puglia", LE: "Puglia", TA: "Puglia",
  CA: "Sardegna", CI: "Sardegna", NU: "Sardegna", OG: "Sardegna", OR: "Sardegna",
  OT: "Sardegna", SS: "Sardegna", SU: "Sardegna", VS: "Sardegna",
  AG: "Sicilia", CL: "Sicilia", CT: "Sicilia", EN: "Sicilia", ME: "Sicilia",
  PA: "Sicilia", RG: "Sicilia", SR: "Sicilia", TP: "Sicilia",
  AR: "Toscana", FI: "Toscana", GR: "Toscana", LI: "Toscana", LU: "Toscana",
  MS: "Toscana", PI: "Toscana", PO: "Toscana", PT: "Toscana", SI: "Toscana",
  BZ: "Trentino-Alto Adige", TN: "Trentino-Alto Adige",
  PG: "Umbria", TR: "Umbria",
  AO: "Valle d'Aosta",
  BL: "Veneto", PD: "Veneto", RO: "Veneto", TV: "Veneto", VE: "Veneto",
  VI: "Veneto", VR: "Veneto",
};

function normalizeProvinceCode(value: string) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 2);
}

function regionFromProvinceCode(value: string) {
  return PROVINCE_REGION_BY_CODE[normalizeProvinceCode(value)] || "";
}

function provinceCodeFromAddress(address: any) {
  if (!address || typeof address !== "object") return "";

  const isoValues = Object.entries(address)
    .filter(([key]) => key.startsWith("ISO3166-2"))
    .map(([, value]) => String(value || "").toUpperCase());

  for (const value of isoValues) {
    const match = value.match(/^IT-([A-Z]{2})$/);
    if (match && PROVINCE_REGION_BY_CODE[match[1]]) {
      return match[1];
    }
  }

  return "";
}


function phoneHref(value: string) {
  const clean = String(value || "").replace(/[^\d+]/g, "");
  return clean ? `tel:${clean}` : "";
}

function emailHref(value: string) {
  const clean = String(value || "").trim();
  return clean ? `mailto:${clean}` : "";
}

async function copyPlainText(value: string) {
  const text = String(value || "");
  if (!text) return false;

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (error) {
    console.warn("CLIPBOARD API ERROR:", error);
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.pointerEvents = "none";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    return copied;
  } catch (error) {
    console.warn("CLIPBOARD FALLBACK ERROR:", error);
    return false;
  }
}

/** Pulsante copia email condiviso da Contatti e Contatti esterni (desktop e mobile). */
function CopyEmailButton({ email }: { email: string }) {
  const [state, setState] = useState<"idle" | "copied" | "error">("idle");
  const timeoutRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
  }, []);
  if (!email.trim()) return null;
  return (
    <button
      type="button"
      aria-label={state === "copied" ? "Email copiata" : `Copia email ${email.trim()}`}
      title={state === "copied" ? "Email copiata!" : state === "error"
        ? "Impossibile copiare l'email" : "Copia indirizzo email"}
      onClick={async (event) => {
        event.stopPropagation();
        const copied = await copyPlainText(email.trim());
        setState(copied ? "copied" : "error");
        if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
        timeoutRef.current = window.setTimeout(() => setState("idle"), 2200);
      }}
      onKeyDown={(event) => event.stopPropagation()}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: 34,
        height: 34,
        flexShrink: 0,
        padding: 0,
        border: state === "copied" ? "1px solid #86efac" : "1px solid #93c5fd",
        borderRadius: 9,
        background: state === "copied" ? "#dcfce7" : "#eff6ff",
        color: state === "copied" ? "#166534" : state === "error" ? "#b91c1c" : "#1d4ed8",
        cursor: "pointer",
        fontSize: 17,
        fontWeight: 900,
        lineHeight: 1,
        verticalAlign: "middle",
      }}
    >
      {state === "copied" ? "✓" : state === "error" ? "!" : (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"
          strokeLinejoin="round" aria-hidden="true">
          <rect x="8" y="8" width="12" height="12" rx="2" />
          <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
        </svg>
      )}
    </button>
  );
}

function normalizePlaceName(value: string) {
  return String(value || "")
    .trim()
    .toLocaleLowerCase("it")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(comune|citta|city|provincia|province|di|del|della)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function geocodeRecruitingCandidateZone(
  zone: string,
  provinceHint = "",
  regionHint = ""
) {
  const query = String(zone || "").trim();
  if (!query) {
    return {
      latitude: null as number | null,
      longitude: null as number | null,
      region: "",
      provinceCode: "",
      displayName: "",
    };
  }

  const exactNeedle = normalizePlaceName(query);
  const normalizedProvinceHint = normalizeProvinceCode(provinceHint);
  const normalizedRegionHint = normalizeItalianRegion(regionHint);

  const fetchRowsFromAppApi = async () => {
    if (typeof window === "undefined") return [];

    const url = new URL("/api/geocode", window.location.origin);
    url.searchParams.set("query", query);
    if (normalizedProvinceHint) {
      url.searchParams.set("province", normalizedProvinceHint);
    }
    if (normalizedRegionHint) {
      url.searchParams.set("region", normalizedRegionHint);
    }

    const response = await fetch(url.toString(), {
      headers: { Accept: "application/json" },
    });

    if (!response.ok) {
      throw new Error("Proxy geolocalizzazione non disponibile");
    }

    const payload = await response.json();
    return Array.isArray(payload?.results) ? payload.results : [];
  };

  const fetchRowsDirectly = async () => {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("countrycodes", "it");
    url.searchParams.set("limit", "20");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("namedetails", "1");
    url.searchParams.set("extratags", "1");
    url.searchParams.set(
      "q",
      [query, normalizedProvinceHint, normalizedRegionHint, "Italia"]
        .filter(Boolean)
        .join(", ")
    );

    const response = await fetch(url.toString(), {
      headers: { "Accept-Language": "it" },
    });

    if (!response.ok) {
      throw new Error("Servizio di geolocalizzazione non disponibile");
    }

    const rows = await response.json();
    return Array.isArray(rows) ? rows : [];
  };

  let rows: any[] = [];

  try {
    rows = await fetchRowsFromAppApi();
  } catch (apiError) {
    console.warn("GEOCODE APP API FALLBACK:", apiError);
    rows = await fetchRowsDirectly();
  }

  if (!rows.length) {
    return {
      latitude: null as number | null,
      longitude: null as number | null,
      region: "",
      provinceCode: "",
      displayName: "",
    };
  }

  const scoredRows = rows
    .map((row: any) => {
      const address = row?.address || {};
      const mainLocalityNames = [
        address.city,
        address.town,
        address.municipality,
        row?.name,
        row?.namedetails?.name,
      ]
        .filter(Boolean)
        .map((value: string) => normalizePlaceName(value));

      const minorLocalityNames = [
        address.village,
        address.hamlet,
        address.suburb,
        address.quarter,
        address.neighbourhood,
      ]
        .filter(Boolean)
        .map((value: string) => normalizePlaceName(value));

      const addressType = normalizePlaceName(
        String(row?.addresstype || row?.type || "")
      );

      const placeRank = Number(row?.place_rank || 0);
      const importance = Number(row?.importance || 0);
      const population = Number(
        row?.extratags?.population ||
          row?.namedetails?.population ||
          0
      );

      const rowProvince = provinceCodeFromAddress(address);
      const rowRegion =
        regionFromProvinceCode(rowProvince) ||
        normalizeItalianRegion(
          address.state || address.region || address.state_district || ""
        );

      let score = 0;

      if (mainLocalityNames.some((name: string) => name === exactNeedle)) {
        score += 220;
      } else if (
        mainLocalityNames.some((name: string) =>
          name.startsWith(exactNeedle)
        )
      ) {
        score += 90;
      }

      if (minorLocalityNames.some((name: string) => name === exactNeedle)) {
        score += 35;
      }

      if (addressType === "city") score += 110;
      else if (addressType === "town") score += 90;
      else if (addressType === "municipality") score += 85;
      else if (addressType === "village") score += 25;
      else if (addressType === "hamlet") score -= 25;
      else if (
        ["suburb", "quarter", "neighbourhood", "locality"].includes(
          addressType
        )
      ) {
        score -= 45;
      }

      if (row?.class === "place") score += 25;

      if (
        row?.class === "boundary" &&
        addressType === "administrative"
      ) {
        if (
          mainLocalityNames.some(
            (name: string) => name === exactNeedle
          )
        ) {
          score += 75;
        } else {
          score -= 35;
        }
      }

      if (normalizedProvinceHint) {
        score +=
          rowProvince === normalizedProvinceHint ? 180 : -90;
      }

      if (normalizedRegionHint) {
        score += rowRegion === normalizedRegionHint ? 70 : -35;
      }

      if (Number.isFinite(importance)) {
        score += importance * 120;
      }

      if (Number.isFinite(population) && population > 0) {
        score += Math.min(55, Math.log10(population + 1) * 8);
      }

      if (placeRank > 0 && placeRank <= 16) score += 25;
      else if (placeRank >= 21) score -= 10;

      return { row, score };
    })
    .sort((a: any, b: any) => b.score - a.score);

  const first = scoredRows[0]?.row;
  if (!first) {
    return {
      latitude: null as number | null,
      longitude: null as number | null,
      region: "",
      provinceCode: "",
      displayName: "",
    };
  }

  const address = first.address || {};
  const provinceCode = provinceCodeFromAddress(address);
  const region =
    regionFromProvinceCode(provinceCode) ||
    normalizeItalianRegion(
      address.state || address.region || address.state_district || ""
    );

  return {
    latitude: Number(first.lat),
    longitude: Number(first.lon),
    region,
    provinceCode,
    displayName: String(first.display_name || query),
  };
}

const cardStyle: React.CSSProperties = {
  background: "white",
  border: "1px solid #e2e8f0",
  borderRadius: 12,
  padding: 16,
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  border: "1px solid #cbd5e1",
  borderRadius: 9,
  padding: "9px 11px",
  fontSize: 14,
  background: "white",
};

const labelStyle: React.CSSProperties = {
  display: "block",
  marginBottom: 5,
  fontSize: 12,
  fontWeight: 800,
  color: "#475569",
};

const buttonStyle: React.CSSProperties = {
  border: 0,
  borderRadius: 9,
  padding: "9px 13px",
  fontWeight: 800,
  cursor: "pointer",
};

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function localMonthKey(date = new Date()) {
  return localDateKey(date).slice(0, 7);
}

function formatDate(value: string) {
  if (!value) return "—";
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;
  return new Intl.DateTimeFormat("it-IT", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(new Date(year, month - 1, day));
}

function formatTime(value: string) {
  return value ? value.slice(0, 5) : "";
}

function candidateFromRow(row: any): Candidate {
  return {
    id: String(row.id),
    contactScope:
      String(row.contact_scope || "internal") === "external"
        ? "external"
        : "internal",
    fullName: String(row.full_name || "").toLocaleUpperCase("it"),
    operationalZone: String(row.operational_zone || ""),
    sectorEnergy: row.sector_energy !== false,
    sectorOther: String(row.sector_other || ""),
    phone: String(row.phone || ""),
    email: String(row.email || ""),
    companyName: String(row.company_name || ""),
    referrer: String(row.referrer || ""),
    createdAt: String(row.created_at || ""),
    updatedAt: String(row.updated_at || row.created_at || ""),
    status: (String(row.contact_status || "DA_CHIAMARE") as CandidateStatus),
    forwardedTo: String(row.forwarded_to || ""),
    provinceCode: normalizeProvinceCode(String(row.province_code || "")),
    region: normalizeItalianRegion(String(row.region || "")),
    latitude:
      row.latitude === null || row.latitude === undefined
        ? null
        : Number(row.latitude),
    longitude:
      row.longitude === null || row.longitude === undefined
        ? null
        : Number(row.longitude),
    waitingRoomNew: Boolean(row.waiting_room_new),
    isFavorite: Boolean(row.is_favorite),
    isHighlighted: Boolean(row.is_highlighted),
    missedCall: Boolean(row.missed_call),
    callbackRequestedAt: row.callback_requested_at || null,
    contactMood: row.contact_mood==="happy"?"happy":row.contact_mood==="sad"?"sad":"none",
  };
}

function noteFromRow(row: any): ContactNote {
  return {
    id: String(row.id),
    candidateId: String(row.candidate_id),
    noteDate: String(row.note_date || ""),
    noteText: String(row.note_text || ""),
    calledByMe: Boolean(row.called_by_me),
    hrSyncPending: Boolean(row.hr_sync_pending),
    createdAt: String(row.created_at || ""),
  };
}

function eventFromRow(row: any): RecruitingEvent {
  return {
    id: String(row.id),
    candidateId: row.candidate_id ? String(row.candidate_id) : null,
    eventDate: String(row.event_date || ""),
    eventTime: String(row.event_time || ""),
    reminderMinutes: Number(row.reminder_minutes ?? 15),
    eventType: String(row.event_type || "CHIAMARE") as EventType,
    customType: String(row.custom_type || ""),
    notes: String(row.notes || ""),
    completed: Boolean(row.completed),
    sourceType: String(row.source_type || ""),
    sourceExternalId: String(row.source_external_id || ""),
    sourceExternalCalendarId: String(
      row.source_external_calendar_id || ""
    ),
  };
}

function crmEventFromRow(row: any): CrmCalendarEvent {
  return {
    id: String(row.id),
    crmEventId: String(row.crm_event_id || ""),
    title: String(row.title || ""),
    notes: String(row.notes || ""),
    clientName: String(row.client_name || ""),
    assignedTo: String(row.assigned_to || ""),
    crmColor: String(row.crm_color || ""),
    causeCode: String(row.cause_code || ""),
    startDate: String(row.start_date || ""),
    startTime: String(row.start_time || "").slice(0, 5),
    endDate: String(row.end_date || ""),
    endTime: String(row.end_time || "").slice(0, 5),
    active: Boolean(row.active),
  };
}

function crmPlainText(value: string) {
  return String(value || "")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<\/(div|p|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" ")
    .trim();
}

const CRM_PROVINCE_CODES = new Set(
  "AG AL AN AO AP AQ AR AT AV BA BG BI BL BN BO BR BS BT BZ CA CB CE CH CI CL CN CO CR CS CT CZ EN FC FE FG FI FM FR GE GO GR IM IS KR LC LE LI LO LT LU MB MC ME MI MN MO MS MT NA NO NU OG OR OT PA PC PD PE PG PI PN PO PR PT PU PV PZ RA RC RE RG RI RM RN RO SA SI SO SP SR SS SU SV TA TE TN TO TP TR TS TV UD VA VB VC VE VI VR VS VT VV".split(
    " "
  )
);

function openCrmMap(url: string) {
  if (!url) return;
  // Never navigate the CRM WebView away from the application.
  // Android APKs should hand Maps links to their native external-link bridge.
  const native = (window as any).AndroidExternalLinks;
  if (native && typeof native.open === "function") {
    try { native.open(url); return; } catch { /* fall back to external window */ }
  }
  // A separate browsing context allows Android WebView hosts configured for
  // external links to dispatch Google Maps without replacing the CRM screen.
  const popup = window.open(url, "_blank", "noopener,noreferrer");
  if (!popup && !/Android/i.test(navigator.userAgent)) {
    // Desktop browser popup blockers: retain an accessible manual link in CRM.
    window.open(url, "_blank");
  }
}

function crmAddress(event: CrmCalendarEvent): string {
  const lines = crmTextLines(event);
  for (const line of lines) {
    const labeled = line.match(/(?:indirizzo|sede appuntamento|luogo appuntamento|ubicazione)\s*[:\-]\s*(.{5,180})/i);
    if (labeled) {
      const value = labeled[1].split("http")[0].trim();
      if (value.length >= 5) return value;
    }
    if (/^(via|viale|piazza|corso|strada|località)\s+/i.test(line)) {
      const value = line.split("http")[0].trim();
      if (value.length >= 5) return value;
    }
  }
  const url = crmMapUrl(event);
  if (url) {
    try {
      const parsed = new URL(url);
      const query = parsed.searchParams.get("query") || parsed.searchParams.get("q") || parsed.searchParams.get("destination");
      if (query && !query.startsWith("http")) return query;
    } catch {}
  }
  return "";
}

function crmMapUrl(event: CrmCalendarEvent) {
  const raw = `${event.notes || ""}\n${event.title || ""}`.replace(
    /&amp;/gi,
    "&"
  );

  const hrefMatch = raw.match(
    /href\s*=\s*["'](https?:\/\/[^"']*(?:maps|goo\.gl|google)[^"']*)["']/i
  );
  if (hrefMatch?.[1]) return hrefMatch[1];

  const bareMatch = raw.match(
    /https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.)?google\.[^\s"'<>]+\/maps)[^\s"'<>]*/i
  );
  return bareMatch?.[0] || "";
}

function crmPhoneNumbers(event: CrmCalendarEvent) {
  const text = crmPlainText(
    `${event.notes || ""} ${event.title || ""}`
  );
  const results: Array<{ display: string; dial: string }> = [];
  const seen = new Set<string>();
  const pattern =
    /(?:^|[^\d])((?:(?:\+|00)39[\s./-]*)?(?:\d[\s./-]*){8,12})(?=$|[^\d])/g;

  for (const match of text.matchAll(pattern)) {
    const display = String(match[1] || "").trim();
    let digits = display.replace(/\D/g, "");

    if (digits.startsWith("0039")) digits = digits.slice(2);
    const localDigits =
      digits.startsWith("39") && digits.length >= 11
        ? digits.slice(2)
        : digits;

    if (localDigits.length < 9 || localDigits.length > 11) continue;
    if (!/^[03]/.test(localDigits)) continue;

    const key = digits || localDigits;
    if (seen.has(key)) continue;
    seen.add(key);

    results.push({
      display,
      dial: digits.startsWith("39") && digits.length >= 11
        ? `+${digits}`
        : localDigits,
    });
  }

  return results;
}

function crmTextLines(event: CrmCalendarEvent) {
  return String(`${event.notes || ""}\n${event.title || ""}`)
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<\/(div|p|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function crmZone(event: CrmCalendarEvent) {
  const lines = crmTextLines(event);

  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].toLocaleUpperCase("it");

    const postalMatch = line.match(
      /(?:\b\d{5}\s+)?([A-ZÀÈÉÌÒÙ][A-ZÀÈÉÌÒÙ'’.\-]*(?:\s+[A-ZÀÈÉÌÒÙ][A-ZÀÈÉÌÒÙ'’.\-]*){0,3})\s*\(([A-Z]{2})\)\b/
    );
    if (postalMatch && CRM_PROVINCE_CODES.has(postalMatch[2])) {
      return `${postalMatch[1].trim()} · ${postalMatch[2]}`;
    }

    const plainMatch = line.match(
      /\b([A-ZÀÈÉÌÒÙ][A-ZÀÈÉÌÒÙ'’.\-]*(?:\s+[A-ZÀÈÉÌÒÙ][A-ZÀÈÉÌÒÙ'’.\-]*){0,3})\s+([A-Z]{2})\b/
    );
    if (plainMatch && CRM_PROVINCE_CODES.has(plainMatch[2])) {
      return `${plainMatch[1].trim()} · ${plainMatch[2]}`;
    }
  }

  return "";
}

function crmZoneHint(event: CrmCalendarEvent) {
  const lines = crmTextLines(event);

  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].trim();
    if (!line) continue;
    if (/https?:\/\//i.test(line)) continue;
    if (/\d{5}/.test(line)) continue;
    if (/\b(?:CELLULARE|FISSO|TEL|EMAIL|REFERENTE|RECESSO|VALUTA|APP\.FIS|CLI\.ASS)\b/i.test(line)) continue;
    if (/\d{5,}/.test(line)) continue;
    if (line.length > 40) continue;

    const clean = line
      .replace(/[^A-Za-zÀ-ÿ'’\-\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!clean || clean.split(" ").length > 4) continue;
    return clean.toLocaleUpperCase("it");
  }

  return "";
}

function activeAgentFromRow(row: any): ActiveAgent {
  return {
    id: String(row.id),
    firstName: String(row.first_name || "").toLocaleUpperCase("it"),
    lastName: String(row.last_name || "").toLocaleUpperCase("it"),
    phone: String(row.phone || ""),
    zone: String(row.zone || ""),
    region: String(row.region || ""),
    dmReference: String(row.dm_reference || row.dm1 || row.dm2 || ""),
    createdAt: String(row.created_at || ""),
    latitude: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
    longitude: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
  };
}

function eventDisplayLabel(event: RecruitingEvent) {
  return event.eventType === "ALTRO" && event.customType.trim()
    ? event.customType.trim().toUpperCase()
    : EVENT_LABELS[event.eventType];
}

function escapeHtml(value: string) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function getMonthCells(monthKey: string) {
  const [year, month] = monthKey.split("-").map(Number);
  const first = new Date(year, month - 1, 1);
  const last = new Date(year, month, 0);
  const mondayIndex = (first.getDay() + 6) % 7;
  const cells: Array<{ dateKey: string; day: number; inMonth: boolean }> = [];

  for (let i = mondayIndex - 1; i >= 0; i -= 1) {
    const d = new Date(year, month - 1, -i);
    cells.push({ dateKey: localDateKey(d), day: d.getDate(), inMonth: false });
  }

  for (let day = 1; day <= last.getDate(); day += 1) {
    const d = new Date(year, month - 1, day);
    cells.push({ dateKey: localDateKey(d), day, inMonth: true });
  }

  while (cells.length % 7 !== 0) {
    const offset = cells.length - mondayIndex - last.getDate() + 1;
    const d = new Date(year, month, offset);
    cells.push({ dateKey: localDateKey(d), day: d.getDate(), inMonth: false });
  }

  return cells;
}

function isGoogleCalendarReconnectError(error: unknown) {
  const message =
    error instanceof Error ? error.message : String(error || "");

  return /token has been expired or revoked|invalid_grant|refresh token|token.*revoked|token.*expired/i.test(
    message
  );
}

function googleCalendarMonthRange(monthKey: string) {
  const cells = getMonthCells(monthKey);
  const firstKey = cells[0]?.dateKey || `${monthKey}-01`;
  const lastKey =
    cells[cells.length - 1]?.dateKey || `${monthKey}-28`;

  const toLocalDate = (key: string) => {
    const [year, month, day] = key.split("-").map(Number);
    return new Date(year, month - 1, day);
  };

  const start = toLocalDate(firstKey);
  const end = toLocalDate(lastKey);
  end.setDate(end.getDate() + 1);

  return {
    timeMin: start.toISOString(),
    timeMax: end.toISOString(),
  };
}

type RecruitingSection =
  | "contacts"
  | "external_contacts"
  | "all_contacts"
  | "calendar"
  | "todos"
  | "map"
  | "hr_notes"
  | "management"
  | "crm_management";

type RecruitingContactScope = "internal" | "external";
type CandidateSortMode =
  | "priority_chronological"
  | "chronological"
  | "alphabetical"
  | "activity";

export default function Recruiting({
  initialSection = "contacts",
  calendarOpenRequest,
  contactScope = "internal",
  contactsOnly = false,
  hideNavigation = false,
  onOpenContact,
  onOpenAppointment,
  onAddToAgents,
}: {
  initialSection?: RecruitingSection;
  calendarOpenRequest?: { sourceKey: string; date: string | null; requestId: number } | null;
  contactScope?: RecruitingContactScope;
  contactsOnly?: boolean;
  hideNavigation?: boolean;
  onOpenContact?: (
    scope: RecruitingContactScope,
    candidateId: string
  ) => void;
  onOpenAppointment?: (
    crmEventId: string,
    mode: "view" | "reschedule"
  ) => void;
  onAddToAgents?: (candidate: {
    id: string;
    fullName: string;
    phone: string;
    email: string;
    operationalZone: string;
    provinceCode: string;
    region: string;
    contactScope: "internal" | "external";
  }) => void;
}) {
  const [ctx, setCtx] = useState<RecruitingContext | null>(null);
  const [section, setSection] = useState<RecruitingSection>(
    initialSection
  );
  const [loading, setLoading] = useState(true);
  const [todoDraft, setTodoDraft] = useState<TodoDraft | null>(null);
  const openTodoDraft = (draft: TodoDraft) => { setTodoDraft(draft); setSection("todos"); };
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [googleCalendarConfigured, setGoogleCalendarConfigured] = useState(false);
  const [googleCalendarConnected, setGoogleCalendarConnected] = useState(false);
  const [googleCalendarNeedsReconnect, setGoogleCalendarNeedsReconnect] =
    useState(false);
  const [googleCalendarBusy, setGoogleCalendarBusy] = useState(false);
  const [showFullGoogleCalendar, setShowFullGoogleCalendar] =
    useState(initialSection === "calendar");
  const [googleExternalEvents, setGoogleExternalEvents] = useState<
    GoogleCalendarExternalEvent[]
  >([]);
  const [googleExternalLoading, setGoogleExternalLoading] =
    useState(false);
  const [googleExternalError, setGoogleExternalError] = useState("");

  const [exportOpen, setExportOpen] = useState(false);
  const [reportManagerOpen, setReportManagerOpen] = useState(false);
  const [exportReports, setExportReports] = useState<Array<{id:string;createdAt:string;candidateIds:string[];noteIds:string[]}>>([]);
  const [exportSelected, setExportSelected] = useState<Set<string>>(() => new Set());
  const [exportNotesSelected, setExportNotesSelected] = useState<Set<string>>(() => new Set());
  const [exportExpanded, setExportExpanded] = useState<Set<string>>(() => new Set());
  const [exportSearch, setExportSearch] = useState("");
  const [exportSortMode, setExportSortMode] = useState<"modified" | "inserted" | "chronological">("modified");
  const [exportHistory, setExportHistory] = useState<Record<string,string[]>>({});
  const [reportsLoading,setReportsLoading] = useState(false);
  const refreshExportReports = async () => {
    if(!ctx) return;
    setReportsLoading(true);
    const {data,error}=await ctx.client.from("recruiting_hr_export_reports")
      .select("id,created_at,candidate_ids,note_ids").eq("owner_key",ctx.ownerKey)
      .order("created_at",{ascending:false});
    setReportsLoading(false);
    if(error){setMessage("Impossibile caricare i report HR da Supabase: "+error.message);return;}
    const reports=(data||[]).map(r=>({id:r.id,createdAt:r.created_at,candidateIds:r.candidate_ids||[],noteIds:r.note_ids||[]}));
    setExportReports(reports);
    const history:Record<string,string[]>={};
    for(const r of reports) for(const id of r.candidateIds)
      history[id]=[...new Set([...(history[id]||[]),new Date(r.createdAt).toLocaleDateString("it-IT")])];
    setExportHistory(history);
  };
  useEffect(()=>{if(ctx) void refreshExportReports();},[ctx]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [allCandidates, setAllCandidates] = useState<Candidate[]>([]);
  const [callbackOpen, setCallbackOpen] = useState(false);
  const [callbackBusy, setCallbackBusy] = useState(false);
  const [callbackError, setCallbackError] = useState("");
  const callbackList = allCandidates.filter(c => c.callbackRequestedAt).sort((a,b) => Date.parse(b.callbackRequestedAt!) - Date.parse(a.callbackRequestedAt!));
  const changeCallback = async (candidate: Candidate, remove = false) => {
    if (!ctx || callbackBusy || (!remove && candidate.callbackRequestedAt)) return;
    setCallbackBusy(true); setCallbackError("");
    try {
      const timestamp = remove ? null : new Date().toISOString();
      let query = ctx.client.from("recruiting_candidates").update({callback_requested_at:timestamp}).eq("id",candidate.id).eq("owner_key",ctx.ownerKey);
      if (!remove) query = query.is("callback_requested_at",null);
      const {error} = await query;
      if (error) throw error;
      const {data,error:readError} = await ctx.client.from("recruiting_candidates").select("callback_requested_at").eq("id",candidate.id).eq("owner_key",ctx.ownerKey).single();
      if (readError || !data) throw readError || new Error("Contatto non trovato");
      const update = (items: Candidate[]) => items.map(c => c.id === candidate.id ? {...c,callbackRequestedAt:data.callback_requested_at || null} : c);
      setCandidates(update); setAllCandidates(update);
    } catch (error:any) { const msg = "Errore lista da richiamare: " + (error?.message || error); setCallbackError(msg); setMessage(msg); }
    finally { setCallbackBusy(false); }
  };
  const [performaCvs, setPerformaCvs] = useState<PerformaCvRecord[]>([]);
  const [cvPopup, setCvPopup] = useState<{ sourceId: string; name: string; url: string } | null>(null);
  const [cvLoading, setCvLoading] = useState(false);
  const [cvSummaryEditor,setCvSummaryEditor]=useState<{id:string;text:string;original:string;loading:boolean;error:string}|null>(null);
  const [cvSummarySaving,setCvSummarySaving]=useState(false);
  const [cvSummaryPresence,setCvSummaryPresence]=useState<Record<string,boolean>>({});
  const openCvSummary=async(candidate:Candidate)=>{
    if(!ctx)return;
    const id=candidate.id;
    setCvSummaryEditor({id,text:"",original:"",loading:true,error:""});
    try {
      const {data,error}=await ctx.client.from("recruiting_candidates").select("cv_summary").eq("id",id).eq("owner_key",ctx.ownerKey).single();
      if(error)throw error;
      const value=String(data?.cv_summary||"");
      setCvSummaryPresence(prev=>({...prev,[id]:!!value.trim()}));
      setCvSummaryEditor(prev=>prev?.id===id?{...prev,text:value,original:value,loading:false}:prev);
    }catch(error:any){setCvSummaryEditor(prev=>prev?.id===id?{...prev,loading:false,error:String(error?.message||error)}:prev);}
  };
  const saveCvSummary=async()=>{
    if(!ctx||!cvSummaryEditor||cvSummaryEditor.loading||cvSummarySaving||cvSummaryEditor.error)return;
    const {id,text}=cvSummaryEditor;
    setCvSummarySaving(true);
    try{
      const {error}=await ctx.client.from("recruiting_candidates").update({cv_summary:text}).eq("id",id).eq("owner_key",ctx.ownerKey).select("id").single();
      if(error)throw error;
      setCvSummaryPresence(prev=>({...prev,[id]:!!text.trim()}));
      setCvSummaryEditor(prev=>prev?.id===id?{...prev,original:text}:prev);
      setMessage("Riassunto CV salvato.");
    }catch(error:any){setMessage("Errore salvataggio riassunto CV: "+(error?.message||error));}
    finally{setCvSummarySaving(false);}
  };

  const [cvZoom, setCvZoom] = useState(1);
  const cvPinchDistance = useRef<number | null>(null);
  const cvPinchStartZoom = useRef(1);

  const normalizeCvPhone = (value: string) => String(value || "").replace(/\D/g, "").replace(/^39(?=\d{9,10}$)/, "");
  const findCvForContact = (contact: { phone: string; email: string }) =>
    performaCvs.find(cv =>
      (normalizeCvPhone(contact.phone).length >= 9 && normalizeCvPhone(cv.phone) === normalizeCvPhone(contact.phone)) ||
      (Boolean(contact.email) && Boolean(cv.email) && cv.email.trim().toLowerCase() === contact.email.trim().toLowerCase())
    );
  const isMobileChatGPT=()=>/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const reserveChatGPTWindow=()=>{if(isMobileChatGPT())return null;const w=window.open("about:blank","_blank","popup,width=1100,height=850");if(w)w.opener=null;return w;};
  const navigateChatGPT=(prompt:string,conversation:string,w:Window|null)=>{
    if(isMobileChatGPT()){window.location.href="https://chatgpt.com/c/"+conversation+"?q="+encodeURIComponent(prompt);return;}
    const url="https://chatgpt.com/c/"+conversation+"?q="+encodeURIComponent(prompt);
    if(w&&!w.closed)w.location.href=url;
    else if(!window.open(url,"_blank","noopener,noreferrer"))setMessage("Finestra bloccata: consenti i popup oppure apri ChatGPT e incolla il comando copiato.");
  };
  const summarizeCv = async (sourceId: string) => {
    if(cvLoading)return;
    const chatWindow:Window|null=null;
    setCvLoading(true);
    let task: ReturnType<typeof getDocument> | undefined;
    try {
      GlobalWorkerOptions.workerSrc=cvSummaryWorker;
      const blob=await getRecruitingPerformaCvBlob(sourceId);
      task=getDocument({data:new Uint8Array(await blob.arrayBuffer())});
      const pdf=await task.promise;
      const pages:string[]=[];
      for(let i=1;i<=pdf.numPages;i++){
        const page=await pdf.getPage(i);
        const content=await page.getTextContent();
        pages.push(content.items.map(item=>"str" in item?item.str+(item.hasEOL?"\n":" "):"").join(""));
      }
      const body=pages.join("\n\n").trim();
      if(body.length<40)throw new Error("CV senza testo estraibile: apri il PDF e allegalo manualmente a ChatGPT.");
      const prompt="Riassumi questo CV in italiano in soli 3 punti brevi (massimo 80 parole): 1. ATTUALMENTE: ruolo, azienda e attività attuali, se espliciti. 2. ESPERIENZE RECENTI: ultimi ruoli, aziende e periodi rilevanti. 3. ENERGIA: indica SI, NO o NON CHIARO in base alle esperienze esplicite in luce, gas, fotovoltaico o altri ambiti energetici; specifica se commerciali. Non inventare, non dedurre l'occupazione attuale da date ambigue, ometti recapiti e dati personali.\n\n"+body;
      if(!isMobileChatGPT()){
        const dialog=document.createElement("dialog");
        dialog.style.cssText="max-width:min(650px,90vw);border:1px solid #ccc;border-radius:12px;padding:20px";
        const heading=document.createElement("h3");heading.textContent="Comando CV pronto";
        const area=document.createElement("textarea");area.value=prompt;area.readOnly=true;area.style.cssText="width:100%;height:160px;box-sizing:border-box";
        const info=document.createElement("p");info.textContent="Clicca Copia e apri ChatGPT, poi premi CTRL+V nella chat.";
        const button=document.createElement("button");button.textContent="COPIA E APRI CHATGPT";
        const close=document.createElement("button");close.textContent="Chiudi";close.style.marginLeft="12px";
        dialog.append(heading,info,area,button,close);document.body.append(dialog);
        dialog.addEventListener("close",()=>dialog.remove());
        close.onclick=()=>dialog.close();
        button.onclick=async()=>{area.focus();area.select();let copied=false;try{copied=document.execCommand("copy");}catch{}if(!copied)copied=await copyPlainText(prompt);if(!copied){info.textContent="Copia non riuscita: seleziona il testo e premi CTRL+C.";return;}const w=reserveChatGPTWindow();navigateChatGPT(prompt,"6b0eb92a-cbd8-83eb-9b9f-2d5aa0b7ed65",w);dialog.close();};
        dialog.showModal();return;
      }
      const copied=await copyPlainText(prompt);
      if(!copied)setMessage("Copia automatica non riuscita: apertura ChatGPT con il comando nel collegamento.");
      // Prefill ChatGPT using the same link mechanism as note summaries.
      setMessage("CV copiato: se il collegamento non precompila il testo, incollalo in ChatGPT.");
      navigateChatGPT(prompt,"6b0eb92a-cbd8-83eb-9b9f-2d5aa0b7ed65",chatWindow);
    } catch(error:any){setMessage("Sintesi CV: "+(error?.message||error));}
    finally{if(task)void task.destroy();setCvLoading(false);}
  };
  const cvSummaryButton=(sourceId:string,detail=false)=><button type="button" disabled={cvLoading} title="Riassumi CV con ChatGPT" aria-label="Riassumi CV con ChatGPT" onClick={e=>{e.stopPropagation();void summarizeCv(sourceId);}} style={{display:"inline-flex",alignItems:"center",justifyContent:"center",gap:3,border:"1px solid #a7f3d0",background:"#ecfdf5",color:"#047857",borderRadius:9,padding:"5px 8px",minHeight:detail?40:32,paddingInline:detail?14:8,fontWeight:800,fontSize:detail?14:12,cursor:"pointer"}}><svg aria-hidden="true" width="24" height="24" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round">{[0,60,120,180,240,300].map(angle=><path key={angle} transform={`rotate(${angle} 24 24)`} d="M24 7 C14 1 5 10 9 20 L24 29 L33 24 L33 14 L24 9 L15 14 L15 24"/>)}</svg>CV</button>;
  const showCv = async (sourceId: string, name: string) => {
    setCvLoading(true);
    try {
      const url = await getRecruitingPerformaCvUrl(sourceId);
      if (!url) throw new Error("Nessun collegamento al curriculum.");
      setCvZoom(1);
      setCvPopup({ sourceId, name, url });
    } catch (error: any) {
      setMessage("Impossibile aprire il CV: " + (error?.message || error));
    } finally { setCvLoading(false); }
  };
  useEffect(() => {
    let active = true;
    const refresh = () => { void listRecruitingPerformaCvs().then(items => {
      if (active) setPerformaCvs(items);
    }).catch(() => {}); };
    refresh();
    const interval = window.setInterval(refresh, 300000);
    return () => { active = false; window.clearInterval(interval); };
  }, []);

  const [notes, setNotes] = useState<ContactNote[]>([]);
  const [noteSummaryPresence,setNoteSummaryPresence]=useState<Record<string,boolean>>({});
  const [noteSummaryEditor,setNoteSummaryEditor]=useState<{id:string;text:string;original:string;loading:boolean;error:string}|null>(null);
  const [noteSummarySaving,setNoteSummarySaving]=useState(false);
  const openNoteSummary=async(note:ContactNote)=>{
    if(!ctx)return;
    const id=note.id;
    setNoteSummaryEditor({id,text:"",original:"",loading:true,error:""});
    try{
      const {data,error}=await ctx.client.from("recruiting_notes").select("note_summary").eq("id",id).eq("owner_key",ctx.ownerKey).single();
      if(error)throw error;
      const value=String(data?.note_summary||"");
      setNoteSummaryPresence(prev=>({...prev,[id]:!!value.trim()}));
      setNoteSummaryEditor(prev=>prev?.id===id?{...prev,text:value,original:value,loading:false}:prev);
    }catch(error:any){setNoteSummaryEditor(prev=>prev?.id===id?{...prev,loading:false,error:String(error?.message||error)}:prev);}
  };
  const saveNoteSummary=async()=>{
    if(!ctx||!noteSummaryEditor||noteSummaryEditor.loading||noteSummarySaving||noteSummaryEditor.error)return;
    const {id,text}=noteSummaryEditor;
    setNoteSummarySaving(true);
    try{
      const {error}=await ctx.client.from("recruiting_notes").update({note_summary:text}).eq("id",id).eq("owner_key",ctx.ownerKey).select("id").single();
      if(error)throw error;
      setNoteSummaryPresence(prev=>({...prev,[id]:!!text.trim()}));
      setNoteSummaryEditor(prev=>prev?.id===id?{...prev,original:text}:prev);
      setMessage("Riassunto nota salvato.");
    }catch(error:any){setMessage("Errore salvataggio riassunto nota: "+(error?.message||error));}
    finally{setNoteSummarySaving(false);}
  };
  const noteSummaryButton=(note:ContactNote)=><button type="button" title="Riassunto nota" aria-label="Riassunto nota" onClick={e=>{e.stopPropagation();void openNoteSummary(note);}} style={{display:"inline-flex",alignItems:"center",justifyContent:"center",border:noteSummaryPresence[note.id]?"1px solid #16a34a":"1px solid #cbd5e1",background:noteSummaryPresence[note.id]?"#16a34a":"#ffffff",color:noteSummaryPresence[note.id]?"#ffffff":"#334155",borderRadius:8,padding:"6px 10px",cursor:"pointer"}}><svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h8"/></svg></button>;

  const [hrStatusSyncItems, setHrStatusSyncItems] = useState<
    HrStatusSyncItem[]
  >([]);
  const [hrIncomingCandidates, setHrIncomingCandidates] = useState<
    HrIncomingCandidate[]
  >([]);
  const [incomingRegionsByZone, setIncomingRegionsByZone] = useState<Record<string, string>>({});

  useEffect(() => {
    const missingZones = [...new Set(
      hrIncomingCandidates
        .filter((candidate) => !candidate.region && !regionFromProvinceCode(candidate.provinceCode))
        .map((candidate) => candidate.operationalZone.trim())
        .filter((zone) => zone && !(zone in incomingRegionsByZone))
    )];
    if (!missingZones.length) return;
    let cancelled = false;
    void (async () => {
      for (const zone of missingZones) {
        try {
          const geo = await geocodeRecruitingCandidateZone(zone);
          if (cancelled) return;
          setIncomingRegionsByZone((previous) => ({
            ...previous,
            [zone]: geo.region || regionFromProvinceCode(geo.provinceCode) || "",
          }));
        } catch {
          if (cancelled) return;
          setIncomingRegionsByZone((previous) => ({ ...previous, [zone]: "" }));
        }
      }
    })();
    return () => { cancelled = true; };
  }, [hrIncomingCandidates]);
  const [incomingNotificationPermission, setIncomingNotificationPermission] =
    useState<NotificationPermission>(() => {
      if (
        typeof window !== "undefined" &&
        "Notification" in window
      ) {
        return Notification.permission;
      }
      return "default";
    });
  const [events, setEvents] = useState<RecruitingEvent[]>([]);
  const [activeReminder, setActiveReminder] = useState<RecruitingEvent | null>(null);
  const [snoozeMinutes, setSnoozeMinutes] = useState(5);
  const [reminderRevision, setReminderRevision] = useState(0);
  const reminderStorageKey = "ge_recruiting_reminders_v2";
  const reminderSavedRef = useRef<{ dismissed: string[]; snoozed: Record<string, number> }>((() => {
    try {
      const parsed = JSON.parse(window.localStorage.getItem("ge_recruiting_reminders_v2") || "{}");
      return { dismissed: Array.isArray(parsed.dismissed) ? parsed.dismissed : [],
        snoozed: parsed.snoozed && typeof parsed.snoozed === "object" ? parsed.snoozed : {} };
    } catch { return { dismissed: [], snoozed: {} }; }
  })());
  const saveReminderState = () => {
    const saved = reminderSavedRef.current;
    saved.dismissed = saved.dismissed.slice(-500);
    try { window.localStorage.setItem(reminderStorageKey, JSON.stringify(saved)); } catch {}
  };
  const snoozedUntilRef = useRef<Record<string, number>>(reminderSavedRef.current.snoozed);
  const notifiedReminderIdsRef = useRef<Set<string>>(new Set(reminderSavedRef.current.dismissed));

  useEffect(() => {
    const check = () => {
      const now = Date.now();
      for (const event of events) {
        if (event.completed || !event.eventTime || !event.eventDate) continue;
        const eventAt = new Date(event.eventDate + "T" + event.eventTime).getTime();
        if (!Number.isFinite(eventAt) || now >= eventAt) continue;
        const due = snoozedUntilRef.current[event.id] ??
          (eventAt - (event.reminderMinutes ?? 15) * 60000);
        if (now < due || notifiedReminderIdsRef.current.has(event.id)) continue;
        // Non riproporre eventi il cui avviso è già scaduto da oltre 2 minuti,
        // tranne quando è stato rimandato esplicitamente.
        if (!snoozedUntilRef.current[event.id] && now - due > 2 * 60000) continue;
        notifiedReminderIdsRef.current.add(event.id);
        reminderSavedRef.current.dismissed.push(event.id);
        saveReminderState();
        setActiveReminder(current => current || event);
        setSnoozeMinutes(5);
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          try { new Notification("Promemoria calendario", {
            body: EVENT_LABELS[event.eventType] + " · " + event.eventDate + " " + event.eventTime,
            icon: "/pwa-icon-192-v2.png", tag: "calendar-" + event.id
          }); } catch {}
        }
        break;
      }
    };
    check();
    const timer = window.setInterval(check, 15000);
    return () => window.clearInterval(timer);
  }, [events, reminderRevision]);

  const [crmCalendarEvents, setCrmCalendarEvents] = useState<
    CrmCalendarEvent[]
  >([]);
  const [crmStatus, setCrmStatus] =
    useState<RecruitingCrmStatus | null>(null);
  const [crmUsername, setCrmUsername] = useState("");
  const [crmPassword, setCrmPassword] = useState("");
  const [crmShowPassword, setCrmShowPassword] = useState(false);
  const [crmBusy, setCrmBusy] = useState(false);
  const [crmMessage, setCrmMessage] = useState("");

  const [performaStatus, setPerformaStatus] =
    useState<RecruitingPerformaStatus | null>(null);
  const [performaUsername, setPerformaUsername] = useState("");
  const [performaPassword, setPerformaPassword] = useState("");
  const [performaShowPassword, setPerformaShowPassword] =
    useState(false);
  const [performaTokenPayload, setPerformaTokenPayload] =
    useState("");
  const [performaSetupOpen, setPerformaSetupOpen] =
    useState(false);
  const [performaTokenSetupOpen, setPerformaTokenSetupOpen] =
    useState(false);
  const [performaBusy, setPerformaBusy] = useState(false);
  const [performaMessage, setPerformaMessage] = useState("");

  const [macroareas, setMacroareas] = useState<Macroarea[]>([]);
  const [activeAgents, setActiveAgents] = useState<ActiveAgent[]>([]);
  const [statusRows, setStatusRows] = useState<RecruitingStatusRow[]>([]);

  const [nameFilter, setNameFilter] = useState("");
  const [everywhereFilter, setEverywhereFilter] = useState("");
  const [zoneFilter, setZoneFilter] = useState("");
  const [phoneFilter, setPhoneFilter] = useState("");
  const [regionFilters, setRegionFilters] = useState<string[]>([]);
  const [sectorFilter, setSectorFilter] = useState<"" | "SI" | "NO">("");
  const [sectorOtherFilter, setSectorOtherFilter] = useState("");
  const [companyFilter, setCompanyFilter] = useState("");
  const [referrerFilter, setReferrerFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | CandidateStatus>("");
  const [excludedStatusFilters, setExcludedStatusFilters] = useState<CandidateStatus[]>([]);
  const [forwardedToFilter, setForwardedToFilter] = useState("");
  const [calledByMeFilter, setCalledByMeFilter] = useState<"" | "SI" | "NO">("");
  const [favoriteFilter, setFavoriteFilter] = useState<"" | "SI">("");
  const [highlightFilter,setHighlightFilter]=useState<""|"SI">("");
  const [badgeFilters,setBadgeFilters]=useState<Array<"missed"|"happy"|"sad">>([]);
  const [lockedCandidateOrder, setLockedCandidateOrder] =
    useState<string[] | null>(null);
  const [mobileExtraFiltersOpen, setMobileExtraFiltersOpen] =
    useState(false);
  const [regionFilterMenuOpen, setRegionFilterMenuOpen] = useState(false);
  const regionFilterMenuRef = useRef<HTMLDivElement>(null);
  const excludeFilterMenuRef = useRef<HTMLDetailsElement>(null);
  const [candidateSortMode, setCandidateSortMode] =
    useState<CandidateSortMode>(() => {
      try {
        const saved = window.localStorage.getItem(
          "recruiting_candidate_sort_mode"
        ) as CandidateSortMode | null;

        return [
          "priority_chronological",
          "chronological",
          "alphabetical",
          "activity",
        ].includes(saved || "")
          ? (saved as CandidateSortMode)
          : "priority_chronological";
      } catch {
        return "priority_chronological";
      }
    });
  const selectedCandidateStorageKey =
    `recruiting_selected_candidate_${contactScope}`;
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(
    () => {
      try {
        return window.localStorage.getItem(
          `recruiting_selected_candidate_${contactScope}`
        );
      } catch {
        return null;
      }
    }
  );
  const selectedCandidateIdRef = useRef<string | null>(
    selectedCandidateId
  );

  useEffect(() => {
    const closeOpenFilterMenus = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;

      const regionMenu = regionFilterMenuRef.current;
      if (
        regionFilterMenuOpen &&
        regionMenu &&
        !regionMenu.contains(target)
      ) {
        setRegionFilterMenuOpen(false);
      }

      const excludeMenu = excludeFilterMenuRef.current;
      if (
        excludeMenu?.open &&
        !excludeMenu.contains(target)
      ) {
        excludeMenu.removeAttribute("open");
      }
    };

    document.addEventListener("pointerdown", closeOpenFilterMenus);
    return () =>
      document.removeEventListener("pointerdown", closeOpenFilterMenus);
  }, [regionFilterMenuOpen]);

  const [contactEditMode, setContactEditMode] = useState(false);
  const [deleteCandidatePromptOpen, setDeleteCandidatePromptOpen] =
    useState(false);
  const [showStatusManager, setShowStatusManager] = useState(false);
  const [newStatusLabel, setNewStatusLabel] = useState("");
  const [newStatusColorKey, setNewStatusColorKey] = useState("slate");
  const [editingStatusCode, setEditingStatusCode] = useState<string | null>(null);
  const [editingStatusLabel, setEditingStatusLabel] = useState("");
  const [editingStatusColorKey, setEditingStatusColorKey] = useState("slate");
  const [showNewContact, setShowNewContact] = useState(false);
  const [duplicateCandidates, setDuplicateCandidates] = useState<Candidate[]>([]);

  const [newName, setNewName] = useState("");
  const [newZone, setNewZone] = useState("");
  const [newSectorEnergy, setNewSectorEnergy] = useState(true);
  const [newSectorChoice, setNewSectorChoice] = useState("");
  const [newSectorOther, setNewSectorOther] = useState("");
  const [newCompanyChoice, setNewCompanyChoice] = useState("");
  const [newCompanyName, setNewCompanyName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newReferrer, setNewReferrer] = useState("");

  const [editName, setEditName] = useState("");
  const [editZone, setEditZone] = useState("");
  const [editProvinceCode, setEditProvinceCode] = useState("");
  const [editRegion, setEditRegion] = useState("");
  const [editSectorEnergy, setEditSectorEnergy] = useState(true);
  const [editSectorOther, setEditSectorOther] = useState("");
  const [editSectorCustom, setEditSectorCustom] = useState("");
  const [editCompanyChoice, setEditCompanyChoice] = useState("");
  const [editCompanyName, setEditCompanyName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editReferrer, setEditReferrer] = useState("");

  const [noteDate, setNoteDate] = useState(localDateKey());
  const [noteText, setNoteText] = useState("");
  const [noteCalledByMe, setNoteCalledByMe] = useState(false);
  const [noteStatusDraft, setNoteStatusDraft] = useState<CandidateStatus>("DA_CHIAMARE");
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteDate, setEditingNoteDate] = useState(localDateKey());
  const [editingNoteText, setEditingNoteText] = useState("");
  const [editingNoteCalledByMe, setEditingNoteCalledByMe] = useState(false);

  const [activityCandidateId, setActivityCandidateId] = useState("");
  const [activityType, setActivityType] = useState<EventType>("CHIAMARE");
  const [activityCustom, setActivityCustom] = useState("");
  const [activityDate, setActivityDate] = useState(localDateKey());
  const [activityTime, setActivityTime] = useState("");
  const [activityNotes, setActivityNotes] = useState("");
  const [activityReminderMinutes, setActivityReminderMinutes] = useState(15);
  const [pushStatus, setPushStatus] = useState<"idle"|"busy"|"enabled"|"unsupported"|"error">("idle");
  const [pushMessage, setPushMessage] = useState("");
  const pushApi = async (action: string, payload: Record<string, unknown> = {}) => {
    const token = action === "public-key" ? "" : await getAdminSessionToken();
    const response = await fetch(supabaseUrl + "/functions/v1/recruiting-calendar-push", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: JSON.stringify({ action, ...payload }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Errore servizio push");
    return data;
  };
  useEffect(() => {
    let cancelled = false;
    const refreshPushStatus = async () => {
      const native = (window as any).AndroidReminders;
      if (native && typeof native.schedule === "function") {
        if (!cancelled) {
          setPushStatus("enabled");
          setPushMessage("Promemoria Android gestiti dall'app. Verifica il permesso nelle impostazioni Android.");
        }
        return;
      }
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        if (!cancelled) {
          setPushStatus("unsupported");
          setPushMessage("Le notifiche push non sono supportate da questa versione dell'APK.");
        }
        return;
      }
      if (Notification.permission === "denied") {
        if (!cancelled) {
          setPushStatus("error");
          setPushMessage("Notifiche bloccate: autorizzale nelle impostazioni Android.");
        }
        return;
      }
      if (Notification.permission !== "granted") return;
      try {
        const registration = await navigator.serviceWorker.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        if (cancelled || !subscription) return;
        await pushApi("subscribe", { subscription: subscription.toJSON() });
        if (!cancelled) {
          setPushStatus("enabled");
          setPushMessage("Notifiche push già attive su questo dispositivo.");
        }
      } catch {
        if (!cancelled) setPushMessage("Non è stato possibile verificare la registrazione push.");
      }
    };
    void refreshPushStatus();
    return () => { cancelled = true; };
  }, []);

  const enableCalendarPush = async () => {
    const native = (window as any).AndroidReminders;
    if (native && typeof native.schedule === "function") {
      setPushStatus("enabled");
      setPushMessage("Promemoria Android disponibili. Controlla che le notifiche siano autorizzate nelle impostazioni dell'app. Gli avvisi sono programmati sul dispositivo, non tramite push remoto.");
      return;
    }

    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setPushStatus("unsupported");
      setPushMessage("Questo browser non supporta le notifiche push.");
      return;
    }
    setPushStatus("busy");
    try {
      const { publicKey } = await pushApi("public-key");
      const permission = await Notification.requestPermission();
      if (permission !== "granted") throw new Error("Autorizza le notifiche nelle impostazioni del browser.");
      const registration = await navigator.serviceWorker.ready;
      const decode = (key: string) => {
        const padded = key.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(key.length / 4) * 4, "=");
        return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
      };
      const existing = await registration.pushManager.getSubscription();
      const subscription = existing || await registration.pushManager.subscribe({
        userVisibleOnly: true, applicationServerKey: decode(publicKey),
      });
      await pushApi("subscribe", { subscription: subscription.toJSON() });
      setPushStatus("enabled");
      setPushMessage("Notifiche Android attivate su questo dispositivo.");
    } catch (error: any) {
      setPushStatus("error");
      setPushMessage(error?.message || "Impossibile attivare le notifiche.");
    }
  };


  const [calendarMonth, setCalendarMonth] = useState(localMonthKey());
  useEffect(() => {
    if (section !== "calendar") return;
    const requested = window.sessionStorage.getItem("ge_calendar_open_date");
    if (!requested) return;
    window.sessionStorage.removeItem("ge_calendar_open_date");
    if (/^\d{4}-\d{2}-\d{2}$/.test(requested)) {
      setCalendarMonth(requested.slice(0, 7));
      setCalendarDate(requested);
    }
  }, [section]);

  const calendarTodayFocusPendingRef = useRef(
    initialSection === "calendar"
  );
  const [calendarSearchFilter, setCalendarSearchFilter] = useState("");
  const [calendarCandidateFilter, setCalendarCandidateFilter] = useState("");
  const [calendarTypeFilter, setCalendarTypeFilter] = useState<"" | EventType>("");
  const [googlePanelOpen, setGooglePanelOpen] = useState(false);
  const [newActivityPanelOpen, setNewActivityPanelOpen] = useState(false);
  const [manualOpen,setManualOpen]=useState(false);
  const [manualCandidate,setManualCandidate]=useState("");
  const [manualCandidateSearch,setManualCandidateSearch]=useState("");
  const [manualCreated,setManualCreated]=useState<{id:string;calendar_id:string}|null>(null);
  const [manualEditing,setManualEditing]=useState<GoogleCalendarExternalEvent|null>(null);
  const [manualCalendars,setManualCalendars]=useState<WritableGoogleCalendar[]>([]);
  const [manualBusy,setManualBusy]=useState(false);
  const [manualError,setManualError]=useState("");
  const [manual,setManual]=useState({calendar_id:"",summary:"",date:localDateKey(),end_date:localDateKey(),start_time:"09:00",end_time:"09:10",all_day:false,location:"",description:""});
  const openManual=async(existing?:GoogleCalendarExternalEvent)=>{
    setManualEditing(existing||null);setManualCandidate(existing?(events.find(e=>e.sourceType==="GOOGLE"&&e.sourceExternalId===existing.id&&e.sourceExternalCalendarId===existing.calendar_id)?.candidateId||""):"");setManualCandidateSearch("");setManualCreated(null);
    setManualOpen(true);setManualBusy(true);setManualError("");setManualCalendars([]);
    const date=localDateKey();setManual(existing?{calendar_id:existing.calendar_id,summary:existing.summary,date:existing.start_date,end_date:existing.end_date||existing.start_date,start_time:existing.start_time||"09:00",end_time:existing.end_time||"10:00",all_day:existing.all_day,location:existing.location,description:existing.description}:{calendar_id:"",summary:"",date,end_date:date,start_time:"09:00",end_time:"09:10",all_day:false,location:"",description:""});
    try{const calendars=await listWritableGoogleCalendars();setManualCalendars(calendars.sort((a,b)=>a.name.localeCompare(b.name,"it")));if(!calendars.length)setManualError("Nessun calendario disponibile in scrittura.");else if(existing&&!calendars.some(c=>c.id===existing.calendar_id))setManualError("Questo evento appartiene a un calendario non modificabile.");}
    catch(e:any){setManualError(e.message||String(e));}finally{setManualBusy(false);}
  };
  const saveManual=async()=>{
    setManualBusy(true);setManualError("");
    try{
      const linked=manualEditing?events.find(e=>e.sourceType==="GOOGLE"&&e.sourceExternalId===manualEditing.id&&e.sourceExternalCalendarId===manualEditing.calendar_id):undefined;
      if((manualCandidate||linked)&&!ctx)throw new Error("Recruiting non disponibile.");
      const saved=manualCreated|| (manualEditing?await updateManualGoogleEvent(manual,manualEditing.calendar_id,manualEditing.id):await createManualGoogleEvent(manual));
      if(!saved?.id)throw new Error("Google non ha restituito l’identificativo evento.");
      setManualCreated({id:saved.id,calendar_id:saved.calendar_id||manual.calendar_id});
      if(ctx&&(manualCandidate||linked)){
        const fields={candidate_id:manualCandidate||null,event_date:manual.date,event_time:manual.all_day?null:manual.start_time,source_external_id:saved.id,source_external_calendar_id:saved.calendar_id||manual.calendar_id};
        const result=linked?await ctx.client.from("recruiting_events").update(fields).eq("id",linked.id).eq("owner_key",ctx.ownerKey):await ctx.client.from("recruiting_events").insert({...fields,owner_key:ctx.ownerKey,event_type:"ALTRO",custom_type:manual.summary.trim(),notes:manual.description.trim(),source_type:"GOOGLE",google_sync_status:"external_import"});
        if(result.error)throw new Error("Evento Google salvato; associazione Recruiting non riuscita. Riprova il salvataggio senza creare duplicati. "+result.error.message);
        await loadAll(ctx);
      }
      setManualOpen(false);setShowFullGoogleCalendar(true);setCalendarOriginFilters(prev=>prev.includes("GOOGLE")?prev:[...prev,"GOOGLE"]);setCalendarMonth(manual.date.slice(0,7));setMessage(manualEditing?"Evento modificato su Google Calendar.":"Evento creato su Google Calendar.");void loadFullGoogleCalendar(manual.date.slice(0,7));}
    catch(e:any){setManualError(e.message||String(e));}finally{setManualBusy(false);}
  };
  type CalendarOrigin = "APP" | "CRM" | "EXTERNAL" | "GOOGLE";
  const [calendarOriginFilters, setCalendarOriginFilters] = useState<
    CalendarOrigin[]
  >(
    initialSection === "calendar"
      ? ["APP", "CRM", "EXTERNAL", "GOOGLE"]
      : ["APP", "CRM"]
  );
  const [calendarCandidateId, setCalendarCandidateId] = useState("");
  const [calendarType, setCalendarType] = useState<EventType>("CHIAMARE");
  const [calendarCustom, setCalendarCustom] = useState("");
  const [calendarDate, setCalendarDate] = useState(localDateKey());
  const [calendarTime, setCalendarTime] = useState("");
  const [calendarNotes, setCalendarNotes] = useState("");

  const [googleImportEvent, setGoogleImportEvent] =
    useState<GoogleCalendarExternalEvent | null>(null);
  const [googleDetailEvent, setGoogleDetailEvent] =
    useState<GoogleCalendarExternalEvent | null>(null);
  const [googleImportCandidateId, setGoogleImportCandidateId] =
    useState("");
  const [googleImportType, setGoogleImportType] =
    useState<EventType>("ALTRO");
  const [googleImportCustom, setGoogleImportCustom] = useState("");
  const [googleImportDate, setGoogleImportDate] =
    useState(localDateKey());
  const [googleImportTime, setGoogleImportTime] = useState("");
  const [googleImportNotes, setGoogleImportNotes] = useState("");
  const [googleImportNewCandidateOpen, setGoogleImportNewCandidateOpen] =
    useState(false);
  const [googleImportNewName, setGoogleImportNewName] = useState("");
  const [googleImportNewZone, setGoogleImportNewZone] = useState("");
  const [googleImportNewPhone, setGoogleImportNewPhone] = useState("");
  const [googleImportNewEmail, setGoogleImportNewEmail] = useState("");
  const [googleImportNewReferrer, setGoogleImportNewReferrer] =
    useState("");
  const [googleImportNewCandidateMessage, setGoogleImportNewCandidateMessage] =
    useState("");

  const [forwardedNewCandidateId, setForwardedNewCandidateId] = useState<string | null>(null);
  const [forwardedNewName, setForwardedNewName] = useState("");
  const [forwardedManagerCandidateId, setForwardedManagerCandidateId] =
    useState<string | null>(null);
  const [forwardedEditingOriginalName, setForwardedEditingOriginalName] =
    useState("");
  const [forwardedEditingName, setForwardedEditingName] =
    useState("");

  const [eventModalId, setEventModalId] = useState<string | null>(null);
  const [eventModalMode, setEventModalMode] = useState<"view" | "edit">("view");
  const [eventEditCandidateId, setEventEditCandidateId] = useState("");
  const [eventEditType, setEventEditType] = useState<EventType>("CHIAMARE");
  const [eventEditCustom, setEventEditCustom] = useState("");
  const [eventEditDate, setEventEditDate] = useState(localDateKey());
  const [eventEditTime, setEventEditTime] = useState("");
  const [eventEditNotes, setEventEditNotes] = useState("");
  const [calendarContactPreviewId, setCalendarContactPreviewId] = useState<string | null>(null);
  const [crmDetailEventId, setCrmDetailEventId] = useState<string | null>(
    null
  );
  const [crmPhoneChoices, setCrmPhoneChoices] = useState<
    Array<{ display: string; dial: string }>
  >([]);
  const [crmResolvedZones, setCrmResolvedZones] = useState<
    Record<string, string>
  >({});

  const [mapView, setMapView] =
    useState<"agents" | "candidates">("agents");
  const [mapCandidateStatusFilters, setMapCandidateStatusFilters] =
    useState<CandidateStatus[]>([]);
  const [mapShowActiveAgents, setMapShowActiveAgents] = useState(false);
  const [mapCandidateGeocoding, setMapCandidateGeocoding] = useState(false);
  const [mapCandidateGeocodingProgress, setMapCandidateGeocodingProgress] =
    useState({ done: 0, total: 0 });
  const [mapMode, setMapMode] = useState<"italy" | "region" | "macroarea">("italy");
  const [mapRegion, setMapRegion] = useState<string>("Umbria");
  const [mapDmFilters, setMapDmFilters] = useState<string[]>(["ALESSIO CEDRONI"]);
  const [focusedMapAgentId, setFocusedMapAgentId] = useState<string | null>(null);
  const [mapMacroareaId, setMapMacroareaId] = useState("");
  const [mapReturnView, setMapReturnView] = useState<{
    mode: "italy" | "macroarea";
    macroareaId: string;
  } | null>(null);
  const [regionsGeoJson, setRegionsGeoJson] = useState<any>(null);
  const [provincesGeoJson, setProvincesGeoJson] = useState<any>(null);
  const [mapBoundariesLoading, setMapBoundariesLoading] = useState(false);
  const [mapBoundariesError, setMapBoundariesError] = useState("");
  const [focusedCandidateMap, setFocusedCandidateMap] =
    useState<CandidateMapPoint | null>(null);
  const [mapRefreshing, setMapRefreshing] = useState(false);
  const [mapCandidateBusyId, setMapCandidateBusyId] = useState<string | null>(null);
  const mapElementRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<L.LayerGroup | null>(null);
  const agentMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  const agentHighlightTimerRef = useRef<number | null>(null);
  const regionsLayerRef = useRef<L.GeoJSON | null>(null);
  const provincesLayerRef = useRef<L.GeoJSON | null>(null);
  const candidateMapGeocodingRef = useRef(false);
  const candidateMapFailedZonesRef = useRef<Set<string>>(new Set());

  // Track incoming HR note IDs during this session; existing notes form the baseline.
  const knownIncomingNoteIdsRef = useRef<Set<string> | null>(null);
  const [newHrNoteAlerts, setNewHrNoteAlerts] = useState<Array<{id:string;candidateName:string;date:string;text:string}>>([]);
  const visibleHrNoteText = (text: string) => {
    // HR appends the user's own notes after this marker: only preceding text is new.
    const preceding = String(text || "").split(/alessio\\s+cedroni\\s+dice\\s*[:：-]?/i)[0].trim();
    if (!preceding || /^alessio\\s+cedroni\\s*(?:dice\\s*)?[:：-]/i.test(preceding) || /^alessio\\s+cedroni\\s+-/i.test(preceding)) return "";
    return preceding;
  };
  const [existingHrNoteAlerts, setExistingHrNoteAlerts] = useState<Array<{id:string;candidateId:string;candidateName:string;date:string;text:string;createdAt:string}>>([]);
  const seenHrAlertIdsRef = useRef<Set<string> | null>(null);
  const [markingHrAlerts, setMarkingHrAlerts] = useState(false);
  const visibleExistingHrAlerts = existingHrNoteAlerts.filter(note => visibleHrNoteText(note.text));
  const markAllExistingHrAlertsRead = async () => {
    if (!ctx || markingHrAlerts || !visibleExistingHrAlerts.length) return;
    setMarkingHrAlerts(true);
    try {
      const ids = visibleExistingHrAlerts.map(note => note.id);
      const { error } = await ctx.client.from("recruiting_hr_note_alerts")
        .update({read_at:new Date().toISOString()}).in("id",ids);
      if (error) throw error;
      setExistingHrNoteAlerts(previous => previous.filter(note => !ids.includes(note.id)));
    } catch (error:any) {
      setMessage("Errore nel segnare tutte le note come lette: " + (error?.message || String(error)));
    } finally {
      setMarkingHrAlerts(false);
    }
  };
  const markExistingHrAlertRead = async (id: string) => {
    if (!ctx) return;
    const { error } = await ctx.client.from("recruiting_hr_note_alerts").update({read_at:new Date().toISOString()}).eq("id",id);
    if (error) { setMessage("Errore salvataggio lettura nota HR: " + error.message); return; }
    setExistingHrNoteAlerts(previous=>previous.filter(note=>note.id!==id));
  };

  const trackNewIncomingHrNotes = (items: HrIncomingCandidate[]) => {
    const current = new Map<string, {id:string;candidateName:string;date:string;text:string}>();
    for (const candidate of items) {
      for (const note of candidate.notes) {
        current.set(note.id, {id:note.id,candidateName:candidate.fullName,date:note.noteDate,text:note.noteText});
      }
    }
    const known = knownIncomingNoteIdsRef.current;
    if (known === null) {
      knownIncomingNoteIdsRef.current = new Set(current.keys());
      return;
    }
    const fresh = [...current.values()].filter(note => !known.has(note.id));
    current.forEach((_, id) => known.add(id));
    if (!fresh.length) return;
    setNewHrNoteAlerts(previous => [...fresh, ...previous].slice(0, 30));
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      try {
        const first = fresh[0];
        new Notification(fresh.length === 1 ? `Nuova nota HR: ${first.candidateName}` : `${fresh.length} nuove note HR`, {
          body: fresh.length === 1 ? `${first.date} · ${first.text.slice(0, 180)}` : fresh.map(item => item.candidateName).slice(0, 3).join(", "),
          icon: "/pwa-icon-192-v2.png",
          tag: "recruiting-hr-new-notes",
        });
      } catch (error) {
        console.warn("HR NOTE NOTIFICATION ERROR:", error);
      }
    }
  };

  const notifyNewIncomingCandidates = (
    ownerKey: string,
    items: HrIncomingCandidate[]
  ) => {
    if (
      typeof window === "undefined" ||
      !("Notification" in window) ||
      Notification.permission !== "granted"
    ) {
      return;
    }

    const storageKey = `recruiting_hr_incoming_notified_${ownerKey}`;
    let notified = new Set<string>();

    try {
      const raw = window.localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        notified = new Set(parsed.map(String));
      }
    } catch {
      notified = new Set<string>();
    }

    const fresh = items.filter((item) => !notified.has(item.id));
    if (!fresh.length) return;

    try {
      const body =
        fresh.length === 1
          ? fresh[0].fullName
          : `${fresh
              .slice(0, 3)
              .map((item) => item.fullName)
              .join(", ")}${fresh.length > 3 ? "…" : ""}`;

      new Notification(
        fresh.length === 1
          ? "Nuovo nominativo da HR"
          : `${fresh.length} nuovi nominativi da HR`,
        {
          body,
          icon: "/pwa-icon-192-v2.png",
          tag: "recruiting-hr-incoming",
        }
      );

      fresh.forEach((item) => notified.add(item.id));
      window.localStorage.setItem(
        storageKey,
        JSON.stringify(Array.from(notified).slice(-500))
      );
    } catch (error) {
      console.warn("HR INCOMING NOTIFICATION ERROR:", error);
    }
  };

  const enableIncomingNotifications = async () => {
    if (
      typeof window === "undefined" ||
      !("Notification" in window)
    ) {
      setMessage(
        "Le notifiche di sistema non sono supportate da questo browser."
      );
      return;
    }

    try {
      const permission = await Notification.requestPermission();
      setIncomingNotificationPermission(permission);

      if (permission === "granted") {
        setMessage(
          "Notifiche attivate: ti avviserò quando arrivano nuovi nominativi HR mentre la webapp è attiva."
        );
        if (ctx) {
          notifyNewIncomingCandidates(
            ctx.ownerKey,
            hrIncomingCandidates
          );
        }
      } else {
        setMessage(
          "Notifiche non attivate. I nuovi nominativi resteranno comunque evidenziati nella sezione IN ARRIVO."
        );
      }
    } catch (error: any) {
      setMessage(
        "Non riesco ad attivare le notifiche: " +
          (error?.message || error)
      );
    }
  };

  const loadAll = async (context?: RecruitingContext) => {
    const active = context || ctx || (await getRecruitingContext());
    if (!ctx) setCtx(active);

    const [
      candidatesResult,
      notesResult,
      hrStatusSyncResult,
      incomingCandidatesResult,
      incomingNotesResult,
      eventsResult,
      crmEventsResult,
      macroResult,
      macroRegionsResult,
      activeAgentsResult,
      statusesResult,
    ] = await Promise.all([
      active.client
        .from("recruiting_candidates")
        .select("id,contact_scope,full_name,operational_zone,sector_energy,sector_other,phone,email,company_name,referrer,created_at,updated_at,contact_status,forwarded_to,province_code,region,latitude,longitude,waiting_room_new,is_favorite,is_highlighted,missed_call,contact_mood,cv_summary,callback_requested_at")
        .order("full_name", { ascending: true }),
      active.client
        .from("recruiting_notes")
        .select("id,candidate_id,note_date,note_text,called_by_me,hr_sync_pending,created_at,note_summary")
        .order("note_date", { ascending: false })
        .order("created_at", { ascending: false }),
      active.client
        .from("recruiting_hr_status_sync_queue")
        .select("id,candidate_id,previous_status,new_status,created_at")
        .order("created_at", { ascending: false }),
      active.client
        .from("recruiting_hr_incoming_candidates")
        .select("id,source_system,source_candidate_id,full_name,operational_zone,province_code,region,phone,email,sector_energy,sector_other,company_name,source_status,source_updated_at,received_at")
        .eq("status", "pending")
        .order("received_at", { ascending: false }),
      active.client
        .from("recruiting_hr_incoming_notes")
        .select("id,incoming_candidate_id,note_date,note_text,created_at")
        .order("note_date", { ascending: true })
        .order("created_at", { ascending: true }),
      active.client
        .from("recruiting_events")
        .select("id,candidate_id,event_date,event_time,reminder_minutes,event_type,custom_type,notes,completed,google_sync_status,google_sync_error,google_synced_at,source_type,source_external_id,source_external_calendar_id")
        .order("event_date", { ascending: true })
        .order("event_time", { ascending: true }),
      active.client
        .from("recruiting_crm_events")
        .select("id,crm_event_id,title,notes,client_name,assigned_to,crm_color,cause_code,start_date,start_time,end_date,end_time,active")
        .eq("active", true)
        .order("start_date", { ascending: true })
        .order("start_time", { ascending: true }),
      active.client
        .from("recruiting_macroareas")
        .select("id,name")
        .order("name", { ascending: true }),
      active.client
        .from("recruiting_macroarea_regions")
        .select("macroarea_id,region"),
      active.client
        .from("recruiting_active_agents")
        .select("id,first_name,last_name,phone,zone,region,dm_reference,dm1,dm2,created_at,latitude,longitude")
        .order("created_at", { ascending: true }),
      active.client
        .from("recruiting_statuses")
        .select("code,label,color_key,sort_order")
        .order("sort_order", { ascending: true })
        .order("label", { ascending: true }),
    ]);

    for (const result of [
      candidatesResult,
      notesResult,
      hrStatusSyncResult,
      incomingCandidatesResult,
      incomingNotesResult,
      eventsResult,
      crmEventsResult,
      macroResult,
      macroRegionsResult,
      activeAgentsResult,
      statusesResult,
    ]) {
      if (result.error) throw result.error;
    }

    // Unread alerts are persisted on Supabase and visible across devices.
    const { data: unreadHrNotes, error: unreadHrNotesError } = await active.client
      .from("recruiting_hr_note_alerts")
      .select("id,candidate_id,candidate_name,note_date,note_text,created_at")
      .is("read_at",null)
      .order("created_at",{ascending:false});
    if (unreadHrNotesError) throw unreadHrNotesError;
    const nextAlerts = (unreadHrNotes || []).map((note:any)=>({
      id:String(note.id),candidateId:String(note.candidate_id||""),
      candidateName:String(note.candidate_name||""),date:String(note.note_date||""),
      text:String(note.note_text||""),createdAt:String(note.created_at||"")
    }));
    const previouslySeen = seenHrAlertIdsRef.current;
    if (previouslySeen && "Notification" in window && Notification.permission === "granted") {
      const fresh = nextAlerts.filter(note=>!previouslySeen.has(note.id));
      if (fresh.length) {
        try { new Notification(fresh.length === 1 ? "Nuova nota HR: " + fresh[0].candidateName : fresh.length + " nuove note HR", {
          body:fresh.length === 1 ? fresh[0].text.slice(0,160) : fresh.map(note=>note.candidateName).slice(0,3).join(", "),
          tag:"recruiting-existing-hr-notes"
        }); } catch {}
      }
    }
    seenHrAlertIdsRef.current = new Set(nextAlerts.map(note=>note.id));
    setExistingHrNoteAlerts(nextAlerts);
    const nextAllCandidates = (candidatesResult.data || []).map(candidateFromRow);
    setCvSummaryPresence(Object.fromEntries((candidatesResult.data||[]).map(row=>[row.id,!!String(row.cv_summary||"").trim()])));
    const nextCandidates = nextAllCandidates.filter(
      (candidate) => candidate.contactScope === contactScope
    );
    setAllCandidates(nextAllCandidates);
    setCandidates(nextCandidates);
    setNotes((notesResult.data || []).map(noteFromRow));
    setNoteSummaryPresence(Object.fromEntries((notesResult.data||[]).map(row=>[row.id,!!String(row.note_summary||"").trim()])));
    setHrStatusSyncItems(
      (hrStatusSyncResult.data || []).map((row: any) => ({
        id: String(row.id),
        candidateId: String(row.candidate_id),
        previousStatus: String(row.previous_status || ""),
        newStatus: String(row.new_status || ""),
        createdAt: String(row.created_at || ""),
      }))
    );

    const incomingNotesByCandidate = new Map<
      string,
      HrIncomingNote[]
    >();
    (incomingNotesResult.data || []).forEach((row: any) => {
      const incomingId = String(row.incoming_candidate_id || "");
      const list = incomingNotesByCandidate.get(incomingId) || [];
      list.push({
        id: String(row.id),
        noteDate: String(row.note_date || ""),
        noteText: String(row.note_text || ""),
        createdAt: String(row.created_at || ""),
      });
      incomingNotesByCandidate.set(incomingId, list);
    });

    const nextIncomingCandidates: HrIncomingCandidate[] =
      (incomingCandidatesResult.data || []).map((row: any) => ({
        id: String(row.id),
        sourceSystem: String(row.source_system || "PERFORMA"),
        sourceCandidateId: String(row.source_candidate_id || ""),
        fullName: String(row.full_name || ""),
        operationalZone: String(row.operational_zone || ""),
        provinceCode: String(row.province_code || ""),
        region: String(row.region || ""),
        phone: String(row.phone || ""),
        email: String(row.email || ""),
        sectorEnergy: Boolean(row.sector_energy),
        sectorOther: String(row.sector_other || ""),
        companyName: String(row.company_name || ""),
        sourceStatus: String(row.source_status || ""),
        sourceUpdatedAt: String(row.source_updated_at || ""),
        receivedAt: String(row.received_at || ""),
        notes: incomingNotesByCandidate.get(String(row.id)) || [],
      }));

    trackNewIncomingHrNotes(nextIncomingCandidates);
    setHrIncomingCandidates(nextIncomingCandidates);
    notifyNewIncomingCandidates(
      active.ownerKey,
      nextIncomingCandidates
    );

    setEvents((eventsResult.data || []).map(eventFromRow));
    setCrmCalendarEvents(
      (crmEventsResult.data || []).map(crmEventFromRow)
    );
    setActiveAgents((activeAgentsResult.data || []).map(activeAgentFromRow));
    setStatusRows(
      (statusesResult.data || []).map((row: any) => ({
        code: String(row.code || ""),
        label: String(row.label || ""),
        colorKey: String(row.color_key || "slate"),
        sortOrder: Number(row.sort_order || 100),
      }))
    );

    const regionMap = new Map<string, string[]>();
    (macroRegionsResult.data || []).forEach((row: any) => {
      const id = String(row.macroarea_id);
      const list = regionMap.get(id) || [];
      list.push(String(row.region));
      regionMap.set(id, list);
    });

    const nextMacroareas = (macroResult.data || []).map((row: any) => ({
      id: String(row.id),
      name: String(row.name || ""),
      regions: (regionMap.get(String(row.id)) || []).sort((a, b) => a.localeCompare(b, "it")),
    }));
    setMacroareas(nextMacroareas);

    const rememberedCandidateId =
      selectedCandidateIdRef.current;
    const rememberedCandidateStillExists =
      Boolean(rememberedCandidateId) &&
      nextAllCandidates.some(
        (candidate) => candidate.id === rememberedCandidateId && (candidate.contactScope === contactScope || !contactsOnly)
      );

    if (!rememberedCandidateId && nextCandidates.length) {
      const firstCandidateId = nextCandidates[0].id;
      selectedCandidateIdRef.current = firstCandidateId;
      setSelectedCandidateId(firstCandidateId);
      try {
        window.localStorage.setItem(
          selectedCandidateStorageKey,
          firstCandidateId
        );
      } catch {
        // localStorage non disponibile: lo stato React resta comunque valido.
      }
    } else if (
      rememberedCandidateId &&
      !rememberedCandidateStillExists
    ) {
      // Solo se il nominativo non esiste più (es. è stato eliminato)
      // azzera la selezione; non saltare automaticamente su un altro contatto.
      selectedCandidateIdRef.current = null;
      setSelectedCandidateId(null);
      try {
        window.localStorage.removeItem(
          selectedCandidateStorageKey
        );
      } catch {
        // Nessuna azione necessaria.
      }
    }
    if (!mapMacroareaId && nextMacroareas.length) {
      setMapMacroareaId(nextMacroareas[0].id);
    }
  };

  const refreshCrmStatus = async () => {
    try {
      const status = await getRecruitingCrmStatus();
      setCrmStatus(status);
      return status;
    } catch (error: any) {
      setCrmMessage(error?.message || String(error));
      return null;
    }
  };

  const saveCrmCredentials = async () => {
    setCrmBusy(true);
    setCrmMessage("");
    try {
      await saveRecruitingCrmCredentials({
        username: crmUsername.trim() || undefined,
        password: crmPassword || undefined,
        ccodsog: "17",
      });
      setCrmUsername("");
      setCrmPassword("");
      await refreshCrmStatus();
      setCrmMessage(
        "Credenziali CRM salvate. Premi TEST CONNESSIONE per verificarle."
      );
    } catch (error: any) {
      setCrmMessage(
        "Errore nel salvataggio credenziali: " +
          (error?.message || error)
      );
    } finally {
      setCrmBusy(false);
    }
  };

  const testCrmConnection = async () => {
    setCrmBusy(true);
    setCrmMessage("");
    try {
      const result = await testRecruitingCrmConnection();
      await refreshCrmStatus();
      setCrmMessage(
        `Connessione CRM riuscita: ${Number(
          result?.event_count || 0
        )} appuntamenti letti.`
      );
    } catch (error: any) {
      await refreshCrmStatus();
      setCrmMessage(
        "Test CRM non riuscito: " + (error?.message || error)
      );
    } finally {
      setCrmBusy(false);
    }
  };

  const syncCrmNow = async () => {
    setCrmBusy(true);
    setCrmMessage("");
    try {
      const result = await syncRecruitingCrmNow();
      await loadAll(ctx || undefined);
      await refreshCrmStatus();
      const googleMessage = result?.google_connected
        ? ` · Google CRM +ENERGIA: ${Number(
            result?.google_synced || 0
          )} aggiornati${Number(result?.google_deleted || 0)
            ? `, ${Number(result.google_deleted)} rimossi`
            : ""}${Number(result?.google_errors || 0)
            ? `, ${Number(result.google_errors)} errori`
            : ""}`
        : " · Google Calendar non collegato.";

      setCrmMessage(
        `Sincronizzazione CRM completata: ${Number(
          result?.event_count || 0
        )} appuntamenti letti.${googleMessage}`
      );
    } catch (error: any) {
      await refreshCrmStatus();
      setCrmMessage(
        "Sincronizzazione CRM non riuscita: " +
          (error?.message || error)
      );
    } finally {
      setCrmBusy(false);
    }
  };

  const refreshPerformaStatus = async () => {
    try {
      const status = await getRecruitingPerformaStatus();
      setPerformaStatus(status);
      return status;
    } catch (error: any) {
      setPerformaMessage(error?.message || String(error));
      return null;
    }
  };

  const connectPerformaWithPassword = async () => {
    if (!performaUsername.trim() || !performaPassword) {
      setPerformaMessage(
        "Inserisci username e password Performa."
      );
      return;
    }

    setPerformaBusy(true);
    setPerformaMessage("");

    try {
      const result = await saveRecruitingPerformaPassword({
        username: performaUsername.trim(),
        password: performaPassword,
      });

      setPerformaPassword("");
      await refreshPerformaStatus();
      await loadAll(ctx || undefined);
      setPerformaSetupOpen(false);

      setPerformaMessage(
        result?.baseline_created
          ? `Performa collegato. ${Number(
              result?.candidate_count || 0
            )} nominativi già presenti sono stati registrati come base: da ora entreranno in IN ARRIVO solo i nuovi.`
          : `Performa collegato. Nuovi nominativi rilevati: ${Number(
              result?.new_count || 0
            )}.`
      );
    } catch (error: any) {
      setPerformaMessage(
        "Collegamento Performa non riuscito: " +
          (error?.message || error)
      );
    } finally {
      setPerformaBusy(false);
    }
  };

  const connectPerformaWithTokens = async () => {
    if (!performaTokenPayload.trim()) {
      setPerformaMessage(
        "Incolla il JSON della risposta token di Performa."
      );
      return;
    }

    setPerformaBusy(true);
    setPerformaMessage("");

    try {
      const result = await saveRecruitingPerformaTokens(
        performaTokenPayload.trim()
      );

      setPerformaTokenPayload("");
      setPerformaTokenSetupOpen(false);
      setPerformaSetupOpen(false);
      await refreshPerformaStatus();
      await loadAll(ctx || undefined);

      setPerformaMessage(
        result?.baseline_created
          ? `Performa collegato. ${Number(
              result?.candidate_count || 0
            )} nominativi già presenti sono stati registrati come base: da ora entreranno in IN ARRIVO solo i nuovi.`
          : `Performa collegato. Nuovi nominativi rilevati: ${Number(
              result?.new_count || 0
            )}.`
      );
    } catch (error: any) {
      setPerformaMessage(
        "Collegamento tramite token non riuscito: " +
          (error?.message || error)
      );
    } finally {
      setPerformaBusy(false);
    }
  };

  const syncPerformaNow = async () => {
    setPerformaBusy(true);
    setPerformaMessage("");

    try {
      const result = await syncRecruitingPerformaNow();
      await loadAll(ctx || undefined);
      await refreshPerformaStatus();

      setPerformaMessage(
        result?.baseline_created
          ? `Prima sincronizzazione completata: ${Number(
              result?.candidate_count || 0
            )} nominativi attuali registrati come base.`
          : `Sincronizzazione Performa completata: ${Number(
              result?.candidate_count || 0
            )} nominativi letti · ${Number(
              result?.new_count || 0
            )} nuovi in IN ARRIVO${Number(
              result?.matched_existing_count || 0
            )
              ? ` · ${Number(
                  result.matched_existing_count
                )} già presenti nei CONTATTI e non duplicati`
              : ""}.`
      );
    } catch (error: any) {
      await refreshPerformaStatus();
      setPerformaMessage(
        "Sincronizzazione Performa non riuscita: " +
          (error?.message || error)
      );
    } finally {
      setPerformaBusy(false);
    }
  };

  const disconnectPerforma = async () => {
    if (
      !await confirmAction(
        "Scollegare Performa Recruit? I nominativi già accettati e la base degli ID già visti resteranno memorizzati."
      )
    ) {
      return;
    }

    setPerformaBusy(true);
    setPerformaMessage("");

    try {
      await disconnectRecruitingPerforma();
      setPerformaUsername("");
      setPerformaPassword("");
      setPerformaTokenPayload("");
      setPerformaSetupOpen(false);
      setPerformaTokenSetupOpen(false);
      await refreshPerformaStatus();
      setPerformaMessage("Performa Recruit scollegato.");
    } catch (error: any) {
      setPerformaMessage(
        "Errore durante lo scollegamento di Performa: " +
          (error?.message || error)
      );
    } finally {
      setPerformaBusy(false);
    }
  };

  useEffect(() => {
    if (section === "hr_notes") {
      void refreshPerformaStatus();
    }
  }, [section]);

  useEffect(() => {
    if (section === "crm_management") {
      void refreshCrmStatus();
    }
  }, [section]);

  useEffect(() => {
    if (!ctx) return;
    const timer = window.setInterval(() => {
      void loadAll(ctx).catch((error) =>
        console.error("CRM CALENDAR REFRESH ERROR:", error)
      );
    }, 120000);
    return () => window.clearInterval(timer);
  }, [ctx]);

  const refreshGoogleCalendarConnectionStatus = async () => {
    try {
      const status = await getGoogleCalendarStatus();
      const needsReconnect = Boolean(status.needs_reconnect);
      const readyConnected =
        Boolean(status.connected) && !needsReconnect;

      setGoogleCalendarConfigured(Boolean(status.configured));
      setGoogleCalendarNeedsReconnect(needsReconnect);
      setGoogleCalendarConnected(readyConnected);
      return readyConnected;
    } catch (error: any) {
      console.error("GOOGLE CALENDAR STATUS ERROR:", error);
      setGoogleCalendarConfigured(false);
      setGoogleCalendarConnected(false);
      setGoogleCalendarNeedsReconnect(false);
      return false;
    }
  };

  const connectGoogleCalendar = async () => {
    setGoogleCalendarBusy(true);
    try {
      const authUrl = await startGoogleCalendarConnection();
      window.location.assign(authUrl);
    } catch (error: any) {
      setMessage(
        "Errore nel collegamento a Google Calendar: " +
          (error?.message || error)
      );
      setGoogleCalendarBusy(false);
    }
  };

  const disconnectGoogle = async () => {
    if (
      !await confirmAction(
        "Scollegare Google Calendar? Gli eventi già creati su Google non verranno eliminati."
      )
    ) {
      return;
    }

    setGoogleCalendarBusy(true);
    try {
      await disconnectGoogleCalendar();
      setGoogleCalendarConnected(false);
      setGoogleCalendarNeedsReconnect(false);
      setShowFullGoogleCalendar(false);
      setGoogleExternalEvents([]);
      setGoogleExternalError("");
      setMessage("Google Calendar scollegato.");
    } catch (error: any) {
      setMessage(
        "Errore durante la disconnessione da Google Calendar: " +
          (error?.message || error)
      );
    } finally {
      setGoogleCalendarBusy(false);
    }
  };

  const loadFullGoogleCalendar = async (
    monthKey = calendarMonth
  ) => {
    if (!googleCalendarConnected) return;

    setGoogleExternalLoading(true);
    setGoogleExternalError("");

    try {
      const range = googleCalendarMonthRange(monthKey);
      const result = await listGoogleCalendarEvents(
        range.timeMin,
        range.timeMax
      );

      if (result?.connected === false) {
        setGoogleCalendarConnected(false);
        setShowFullGoogleCalendar(false);
        setGoogleExternalEvents([]);
        return;
      }

      setGoogleExternalEvents(
        Array.isArray(result?.events) ? result.events : []
      );
    } catch (error: any) {
      console.error("GOOGLE COMPLETE CALENDAR ERROR:", error);

      if (isGoogleCalendarReconnectError(error)) {
        setGoogleCalendarConnected(false);
        setGoogleCalendarNeedsReconnect(true);
        setGooglePanelOpen(true);
        setShowFullGoogleCalendar(false);
        setGoogleExternalEvents([]);
        setGoogleExternalError(
          "Autorizzazione Google scaduta o revocata. Premi RICOLLEGA GOOGLE."
        );
      } else {
        setGoogleExternalError(error?.message || String(error));
      }
    } finally {
      setGoogleExternalLoading(false);
    }
  };

  const syncAllGoogle = async () => {
    setGoogleCalendarBusy(true);
    try {
      const result = await syncAllGoogleCalendarEvents();
      if (!result?.connected) {
        setGoogleCalendarConnected(false);
        setMessage("Collega prima Google Calendar.");
        return;
      }

      setGoogleCalendarConnected(true);
      setMessage(
        `Google Calendar sincronizzato: ${Number(
          result.synced || 0
        )} attività${Number(result.skipped || 0)
          ? ` · ${Number(
              result.skipped || 0
            )} importate da Google lasciate solo nel calendario interno`
          : ""}${Number(result.errors || 0)
          ? ` · ${Number(result.errors || 0)} errori`
          : ""}.`
      );
      await loadAll(ctx || undefined);
    } catch (error: any) {
      if (isGoogleCalendarReconnectError(error)) {
        setGoogleCalendarConnected(false);
        setGoogleCalendarNeedsReconnect(true);
        setGooglePanelOpen(true);
        setMessage(
          "Autorizzazione Google scaduta o revocata. Premi RICOLLEGA GOOGLE."
        );
      } else {
        setMessage(
          "Errore durante la sincronizzazione Google Calendar: " +
            (error?.message || error)
        );
      }
    } finally {
      setGoogleCalendarBusy(false);
    }
  };

  const syncEventToGoogleIfConnected = async (eventId: string) => {
    if (!googleCalendarConnected) return true;

    try {
      const result = await syncGoogleCalendarEvent(eventId);
      if (result?.connected === false) {
        setGoogleCalendarConnected(false);
        return false;
      }
      return true;
    } catch (error: any) {
      console.error("GOOGLE CALENDAR EVENT SYNC ERROR:", error);

      if (isGoogleCalendarReconnectError(error)) {
        setGoogleCalendarConnected(false);
        setGoogleCalendarNeedsReconnect(true);
        setGooglePanelOpen(true);
        setMessage(
          "Attività salvata nella webapp. Autorizzazione Google scaduta o revocata: premi RICOLLEGA GOOGLE."
        );
      } else {
        setMessage(
          "Attività salvata nella webapp, ma Google Calendar non si è sincronizzato: " +
            (error?.message || error)
        );
      }
      return false;
    }
  };

  useEffect(() => {
    void (async () => {
      setLoading(true);
      try {
        const context = await getRecruitingContext();
        setCtx(context);
        await loadAll(context);
      } catch (error: any) {
        console.error(error);
        setMessage("Errore nel caricamento RECRUITING: " + (error?.message || error));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    void (async () => {
      const params = new URLSearchParams(window.location.search);
      const googleResult = params.get("google_calendar");
      const googleMessage = params.get("google_calendar_message");

      const connected = await refreshGoogleCalendarConnectionStatus();

      if (googleResult) {
        calendarTodayFocusPendingRef.current = true;
        setCalendarMonth(localMonthKey());
        setCalendarOriginFilters([
          "APP",
          "CRM",
          "EXTERNAL",
          "GOOGLE",
        ]);
        setCalendarCandidateFilter("");
        setCalendarTypeFilter("");
        setShowFullGoogleCalendar(true);
        setSection("calendar");

        if (googleResult === "connected") {
          setGoogleCalendarConnected(true);
          setGoogleCalendarNeedsReconnect(false);
          setMessage(
            "Google Calendar collegato. Creati i calendari CHIAMARE HR, APPUNTAMENTO IN ZONA HR, APPUNTAMENTO IN SEDE HR, VIDEOCALL HR e ALTRO HR. Premi SINCRONIZZA ORA per spostare anche le attività già presenti nei calendari corretti."
          );
        } else if (googleResult === "error") {
          setMessage(
            "Collegamento Google Calendar non riuscito" +
              (googleMessage ? `: ${googleMessage}` : ".")
          );
        }

        const cleanUrl =
          window.location.pathname +
          window.location.hash;
        window.history.replaceState({}, document.title, cleanUrl);
      } else {
        setGoogleCalendarConnected(connected);
      }
    })();
  }, []);

  const selectedCandidate =
    (section === "all_contacts" && !contactsOnly ? allCandidates : candidates).find((candidate) => candidate.id === selectedCandidateId) || null;

  useEffect(()=>{
    if(!ctx||!selectedCandidateId)return;
    let active=true;
    const id=selectedCandidateId;
    void (async()=>{
      try{
        const {data,error}=await ctx.client.from("recruiting_candidates").select("cv_summary").eq("id",id).eq("owner_key",ctx.ownerKey).single();
        if(active&&!error)setCvSummaryPresence(prev=>({...prev,[id]:!!String(data?.cv_summary||"").trim()}));
      }catch(error){console.warn("Caricamento stato riassunto CV",error);}
    })();
    return ()=>{active=false;};
  },[ctx,selectedCandidateId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        "recruiting_candidate_sort_mode",
        candidateSortMode
      );
    } catch {
      // La preferenza resta comunque valida nella sessione corrente.
    }
  }, [candidateSortMode]);

  useEffect(() => {
    selectedCandidateIdRef.current = selectedCandidateId;

    try {
      if (selectedCandidateId) {
        window.localStorage.setItem(
          selectedCandidateStorageKey,
          selectedCandidateId
        );
      } else {
        window.localStorage.removeItem(
          selectedCandidateStorageKey
        );
      }
    } catch {
      // localStorage non disponibile: la selezione resta comunque in memoria.
    }
  }, [selectedCandidateId, selectedCandidateStorageKey]);

  useEffect(() => {
    if (!selectedCandidate) return;
    setContactEditMode(false);
    setActivityCandidateId(selectedCandidate.id);
    setEditName(selectedCandidate.fullName);
    setEditZone(selectedCandidate.operationalZone);
    setEditProvinceCode(selectedCandidate.provinceCode);
    setEditRegion(selectedCandidate.region);
    setEditSectorEnergy(selectedCandidate.sectorEnergy);
    setEditSectorOther(selectedCandidate.sectorOther);
    setEditSectorCustom("");
    setEditCompanyChoice(selectedCandidate.companyName || "");
    setEditCompanyName("");
    setEditPhone(selectedCandidate.phone);
    setEditEmail(selectedCandidate.email);
    setEditReferrer(selectedCandidate.referrer || "");

    // Per una nuova nota il flag parte selezionato: l'utente può sempre
    // toglierlo manualmente se la nota non deriva da una chiamata propria.
    setNoteCalledByMe(true);

    // Lo stato mostrato nel blocco Note deve sempre partire dall'ultimo
    // stato effettivamente salvato per questo contatto.
    setNoteStatusDraft(
      selectedCandidate.status || "DA_CHIAMARE"
    );
  }, [
    selectedCandidateId,
    selectedCandidate?.fullName,
    selectedCandidate?.status,
  ]);

  const normalizeFilterValue = (value: string) =>
    String(value || "")
      .trim()
      .toLocaleLowerCase("it")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

  const normalizeCandidateName = (value: string) =>
    normalizeFilterValue(value).replace(/\s+/g, " ");

  const existingOtherSectors = useMemo(
    () =>
      Array.from(
        new Set(
          allCandidates
            .filter((candidate) => !candidate.sectorEnergy)
            .map((candidate) => candidate.sectorOther.trim())
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b, "it")),
    [allCandidates]
  );

  const existingCompanies = useMemo(
    () =>
      Array.from(
        new Set(
          allCandidates
            .filter((candidate) => candidate.sectorEnergy)
            .map((candidate) => candidate.companyName.trim())
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b, "it")),
    [allCandidates]
  );

  const existingReferrers = useMemo(
    () =>
      Array.from(
        new Set(
          allCandidates
            .filter((candidate) => candidate.contactScope === "external")
            .map((candidate) => candidate.referrer.trim())
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b, "it")),
    [allCandidates]
  );

  const existingZones = useMemo(
    () =>
      Array.from(
        new Set(
          candidates
            .map((candidate) => candidate.operationalZone.trim())
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b, "it")),
    [candidates]
  );

  const existingForwardedRecipients = useMemo(
    () =>
      Array.from(
        new Set(
          candidates
            .map((candidate) => candidate.forwardedTo.trim())
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b, "it")),
    [candidates]
  );

  const alphabeticalCandidates = useMemo(
    () =>
      [...candidates].sort((a, b) =>
        a.fullName.localeCompare(b.fullName, "it")
      ),
    [candidates]
  );

  const alphabeticalAllCandidates = useMemo(
    () =>
      [...allCandidates].sort((a, b) =>
        a.fullName.localeCompare(b.fullName, "it", {
          sensitivity: "base",
        })
      ),
    [allCandidates]
  );

  const statusDefinitions = useMemo(() => {
    const overrides = new Map(
      statusRows.map((row) => [row.code, row])
    );

    const defaults = CANDIDATE_STATUS_OPTIONS.flatMap(
      ([code, definition], index) => {
        const override = overrides.get(code);
        if (override?.colorKey === "__deleted__") return [];

        const colorKey =
          override?.colorKey ||
          DEFAULT_STATUS_COLOR_KEY[code] ||
          "slate";
        const palette = statusPaletteByKey(colorKey);

        return [{
          code,
          label: override?.label || definition.label,
          colorKey,
          sortOrder: override?.sortOrder ?? index,
          background: palette.background,
          color: palette.color,
          border: palette.border,
        }];
      }
    );

    const defaultCodes = new Set(
      CANDIDATE_STATUS_OPTIONS.map(([code]) => code)
    );
    const custom = statusRows
      .filter(
        (row) =>
          !defaultCodes.has(row.code) &&
          row.colorKey !== "__deleted__"
      )
      .map((row) => {
        const palette = statusPaletteByKey(row.colorKey);
        return {
          code: row.code,
          label: row.label,
          colorKey: row.colorKey,
          sortOrder: row.sortOrder,
          background: palette.background,
          color: palette.color,
          border: palette.border,
        };
      });

    const sorted = [...defaults, ...custom].sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.label.localeCompare(b.label, "it");
    });

    // Lo stato della prima richiamata deve stare subito dopo
    // "DA CHIAMARE PER LA PRIMA VOLTA", anche con ordinamenti personalizzati.
    const callbackCode = "CHIAMATO_RICHIAMARE_PRIMA_CHIACCHIERATA";
    const callbackIndex = sorted.findIndex((item) => item.code === callbackCode);
    const firstCallIndex = sorted.findIndex((item) => item.code === "DA_CHIAMARE");
    if (callbackIndex >= 0 && firstCallIndex >= 0) {
      const [callbackStatus] = sorted.splice(callbackIndex, 1);
      sorted.splice(sorted.findIndex((item) => item.code === "DA_CHIAMARE") + 1, 0, callbackStatus);
    }
    return sorted;
  }, [statusRows]);

  const statusDefinitionMap = useMemo(
    () => new Map(statusDefinitions.map((item) => [item.code, item])),
    [statusDefinitions]
  );

  const getStatusDefinition = (code: string) => {
    const existing = statusDefinitionMap.get(code);
    if (existing) return existing;

    const palette = statusPaletteByKey("slate");
    return {
      code,
      label: code || "STATO",
      colorKey: "slate",
      sortOrder: 9999,
      background: palette.background,
      color: palette.color,
      border: palette.border,
    };
  };

  const calledByMeCandidateIds = useMemo(
    () =>
      new Set(
        notes
          .filter((note) => note.calledByMe)
          .map((note) => note.candidateId)
      ),
    [notes]
  );

  const [expandedLatestNoteIds, setExpandedLatestNoteIds] = useState<Set<string>>(() => new Set());
  const latestNoteByCandidateId = useMemo(() => {
    const latest = new Map<string, ContactNote>();
    for (const note of notes) {
      if (!note.noteText?.trim()) continue;
      const previous = latest.get(note.candidateId);
      if (!previous || (note.noteDate + "|" + note.createdAt) > (previous.noteDate + "|" + previous.createdAt)) {
        latest.set(note.candidateId, note);
      }
    }
    return latest;
  }, [notes]);

  const lastNoteSortKeyByCandidateId = useMemo(() => {
    const latest = new Map<string, string>();

    notes.forEach((note) => {
      const key = `${note.noteDate}|${note.createdAt}`;
      const current = latest.get(note.candidateId);
      if (!current || key > current) {
        latest.set(note.candidateId, key);
      }
    });

    return latest;
  }, [notes]);

  const allNotesSearchByCandidateId = useMemo(() => {
    const byCandidate = new Map<string, string[]>();
    for (const note of notes) {
      const existing = byCandidate.get(note.candidateId) || [];
      existing.push(note.noteText || "");
      byCandidate.set(note.candidateId, existing);
    }
    return byCandidate;
  }, [notes]);

  const filteredCandidates = useMemo(() => {
    const everywhereWords = normalizeFilterValue(everywhereFilter).split(/\s+/).filter(Boolean);
    const nameNeedle = normalizeFilterValue(nameFilter);
    const zoneNeedle = normalizeFilterValue(zoneFilter);
    const phoneNeedle = String(phoneFilter || "").replace(/\D/g, "");
    const selectedRegionNeedles = new Set(
      regionFilters.map((region) => normalizeFilterValue(region))
    );
    const excludedStatuses = new Set(excludedStatusFilters);
    const sectorOtherNeedle = normalizeFilterValue(sectorOtherFilter);
    const companyNeedle = normalizeFilterValue(companyFilter);
    const referrerNeedle = normalizeFilterValue(referrerFilter);
    const forwardedNeedle = normalizeFilterValue(forwardedToFilter);

    const candidateGeneralChronologyKey = (candidate: Candidate) => {
      const lastNote =
        lastNoteSortKeyByCandidateId.get(candidate.id) || "";
      const updated = candidate.updatedAt
        ? `${candidate.updatedAt.slice(0, 10)}|${candidate.updatedAt}`
        : "";
      const created = candidate.createdAt
        ? `${candidate.createdAt.slice(0, 10)}|${candidate.createdAt}`
        : "";

      return [lastNote, updated, created]
        .filter(Boolean)
        .sort()
        .at(-1) || "";
    };

    const candidateNoteChronologyKey = (candidate: Candidate) => {
      const lastNote =
        lastNoteSortKeyByCandidateId.get(candidate.id) || "";
      if (lastNote) return lastNote;

      const fallback = candidate.updatedAt || candidate.createdAt || "";
      return fallback
        ? `${fallback.slice(0, 10)}|${fallback}`
        : "";
    };

    const activityRank = (candidate: Candidate) => {
      const code = String(candidate.status || "")
        .trim()
        .toLocaleUpperCase("it");
      const label = String(
        getStatusDefinition(candidate.status).label || ""
      )
        .trim()
        .toLocaleUpperCase("it");

      if (code === "DA_CHIAMARE") return 0;
      if (code === "CHIAMATO_RICHIAMARE_PRIMA_CHIACCHIERATA") return 0.5;

      if (
        code === "DA_RICHIAMARE" ||
        code === "DA_RISENTIRE" ||
        code === "CHIAMATO" ||
        label.includes("DA RICHIAMARE") ||
        label.includes("DA RISENTIRE")
      ) {
        return 1;
      }

      if (code === "IN_TRATTATIVA" || label.includes("IN TRATTATIVA")) {
        return 2;
      }

      if (code === "INVIATO_MANDATO" || label.includes("INVIATO MANDATO")) {
        return 3;
      }

      if (
        code === "INVIATO_PROVVIGIONALE" ||
        label.includes("INVIATO PROVVIGIONALE")
      ) {
        return 4;
      }

      if (
        code === "FISSATA_VIDEOCALL" ||
        code === "FISSATO_VIDEOCALL" ||
        label.includes("VIDEOCALL")
      ) {
        return 5;
      }

      if (
        code === "FISSATO_APPUNTAMENTO" ||
        code === "FISSATA_APPUNTAMENTO" ||
        label.includes("FISSATO APPUNTAMENTO") ||
        label.includes("FISSATA APPUNTAMENTO")
      ) {
        return 6;
      }

      if (
        code === "DA_CHIAMARE_NUOVAMENTE" ||
        label.includes("DA CHIAMARE NUOVAMENTE")
      ) {
        return 7;
      }

      if (code === "INOLTRATO_A" || label.includes("INOLTRATO A")) {
        return 8;
      }

      if (code === "KO" || label === "KO") {
        return 100;
      }

      return 9;
    };

    return (section === "all_contacts" && !contactsOnly ? allCandidates : candidates).filter((candidate) => {
      if (everywhereWords.length) {
        const searchable = normalizeFilterValue([
          candidate.fullName, candidate.operationalZone, candidate.sectorOther,
          candidate.phone, candidate.email, candidate.companyName, candidate.referrer,
          candidate.status, getStatusDefinition(candidate.status).label,
          candidate.forwardedTo, candidate.provinceCode, candidate.region,
          candidate.createdAt, candidate.updatedAt, candidate.contactScope,
          ...(allNotesSearchByCandidateId.get(candidate.id) || [])
        ].join(" "));
        if (!everywhereWords.every(word => searchable.includes(word))) return false;
      }
      if (
        nameNeedle &&
        !normalizeFilterValue(candidate.fullName).includes(nameNeedle)
      ) {
        return false;
      }

      if (
        zoneNeedle &&
        !normalizeFilterValue(candidate.operationalZone).includes(zoneNeedle)
      ) {
        return false;
      }

      if (
        phoneNeedle &&
        !String(candidate.phone || "")
          .replace(/\D/g, "")
          .includes(phoneNeedle)
      ) {
        return false;
      }

      if (
        selectedRegionNeedles.size > 0 &&
        !selectedRegionNeedles.has(
          normalizeFilterValue(candidate.region)
        )
      ) {
        return false;
      }

      if (sectorFilter === "SI" && !candidate.sectorEnergy) return false;
      if (sectorFilter === "NO" && candidate.sectorEnergy) return false;

      if (
        sectorFilter === "NO" &&
        sectorOtherNeedle &&
        normalizeFilterValue(candidate.sectorOther) !== sectorOtherNeedle
      ) {
        return false;
      }

      if (
        sectorFilter === "SI" &&
        companyNeedle &&
        normalizeFilterValue(candidate.companyName) !== companyNeedle
      ) {
        return false;
      }

      if (
        contactScope === "external" &&
        referrerNeedle &&
        normalizeFilterValue(candidate.referrer) !== referrerNeedle
      ) {
        return false;
      }

      if (statusFilter && candidate.status !== statusFilter) return false;
      if (excludedStatuses.has(candidate.status)) return false;

      if (
        statusFilter === "INOLTRATO_A" &&
        forwardedNeedle &&
        normalizeFilterValue(candidate.forwardedTo) !== forwardedNeedle
      ) {
        return false;
      }

      if (favoriteFilter === "SI" && !candidate.isFavorite) return false;
      if (highlightFilter === "SI" && !candidate.isHighlighted) return false;
      if (badgeFilters.length && !badgeFilters.some(kind=>kind==="missed"?candidate.missedCall:candidate.contactMood===kind)) return false;

      const calledByMe = calledByMeCandidateIds.has(candidate.id);
      if (calledByMeFilter === "SI" && !calledByMe) return false;
      if (calledByMeFilter === "NO" && calledByMe) return false;

      return true;
    }).sort((a, b) => {
      // Questa priorità resta sempre valida, qualunque ordinamento venga
      // scelto: i nuovi accettati dalla SALA D'ATTESA devono rimanere in cima
      // finché non vengono realmente lavorati.
      if (a.waitingRoomNew !== b.waitingRoomNew) {
        return a.waitingRoomNew ? -1 : 1;
      }

      if (a.waitingRoomNew && b.waitingRoomNew) {
        const aCreated = a.createdAt || "";
        const bCreated = b.createdAt || "";
        if (aCreated !== bCreated) {
          return bCreated.localeCompare(aCreated);
        }
      }

      if (candidateSortMode === "alphabetical") {
        return a.fullName.localeCompare(b.fullName, "it");
      }

      if (candidateSortMode === "chronological") {
        // Da chiamare prima; le prime richiamate vengono subito dopo.
        // All'interno dei gruppi resta la cronologia (dalla più recente).
        const chronologicalRank = (status: string) =>
          status === "DA_CHIAMARE" ? 0 :
          status === "CHIAMATO_RICHIAMARE_PRIMA_CHIACCHIERATA" ? 1 : 2;
        const aRank = chronologicalRank(a.status);
        const bRank = chronologicalRank(b.status);
        if (aRank !== bRank) return aRank - bRank;

        const aLast = candidateNoteChronologyKey(a);
        const bLast = candidateNoteChronologyKey(b);

        if (aLast !== bLast) {
          return bLast.localeCompare(aLast);
        }

        return a.fullName.localeCompare(b.fullName, "it");
      }

      if (candidateSortMode === "activity") {
        const aRank = activityRank(a);
        const bRank = activityRank(b);

        if (aRank !== bRank) {
          return aRank - bRank;
        }

        const aLast = candidateGeneralChronologyKey(a);
        const bLast = candidateGeneralChronologyKey(b);

        if (aLast !== bLast) {
          return bLast.localeCompare(aLast);
        }

        return a.fullName.localeCompare(b.fullName, "it");
      }

      // PRIORITÀ + CRONOLOGICO: prima i contatti da chiamare,
      // subito dopo chi va richiamato per la prima chiacchierata.
      const priorityRank = (status: string) =>
        status === "DA_CHIAMARE" ? 0 :
        status === "CHIAMATO_RICHIAMARE_PRIMA_CHIACCHIERATA" ? 1 : 2;
      const aPriority = priorityRank(a.status);
      const bPriority = priorityRank(b.status);
      if (aPriority !== bPriority) return aPriority - bPriority;

      if (aPriority !== 0) {
        const aLast = candidateGeneralChronologyKey(a);
        const bLast = candidateGeneralChronologyKey(b);
        if (aLast !== bLast) return bLast.localeCompare(aLast);
      }
      return a.fullName.localeCompare(b.fullName, "it");
    }).sort((a, b) => {
      if (!lockedCandidateOrder?.length) return 0;

      const aIndex = lockedCandidateOrder.indexOf(a.id);
      const bIndex = lockedCandidateOrder.indexOf(b.id);

      if (aIndex === -1 && bIndex === -1) return 0;
      if (aIndex === -1) return 1;
      if (bIndex === -1) return -1;
      return aIndex - bIndex;
    });
  }, [
    candidates,
    allCandidates,
    section,
    contactsOnly,
    everywhereFilter,
    allNotesSearchByCandidateId,
    lastNoteSortKeyByCandidateId,
    candidateSortMode,
    statusDefinitions,
    nameFilter,
    zoneFilter,
    phoneFilter,
    regionFilters,
    sectorFilter,
    sectorOtherFilter,
    companyFilter,
    referrerFilter,
    contactScope,
    statusFilter,
    excludedStatusFilters,
    forwardedToFilter,
    favoriteFilter,
    highlightFilter,
    badgeFilters,
    calledByMeFilter,
    calledByMeCandidateIds,
    lockedCandidateOrder,
  ]);

  useEffect(() => {
    setLockedCandidateOrder(null);
  }, [
    candidateSortMode,
    nameFilter,
    everywhereFilter,
    zoneFilter,
    phoneFilter,
    regionFilters,
    sectorFilter,
    sectorOtherFilter,
    companyFilter,
    referrerFilter,
    contactScope,
    statusFilter,
    excludedStatusFilters,
    forwardedToFilter,
    favoriteFilter,
    highlightFilter,
    badgeFilters,
    calledByMeFilter,
  ]);

  const exportCandidates = useMemo(() => {
    const latestNoteByCandidate = new Map<string, string>();
    for (const note of notes) {
      if (!note.noteText?.trim()) continue;
      const date = String(note.createdAt || note.noteDate || "");
      const previous = latestNoteByCandidate.get(note.candidateId) || "";
      if (date > previous) latestNoteByCandidate.set(note.candidateId, date);
    }
    const activityDate = (candidate: Candidate) => [
      String(candidate.createdAt || ""),
      String(candidate.updatedAt || ""),
      latestNoteByCandidate.get(candidate.id) || "",
    ].sort().pop() || "";
    return filteredCandidates
      .filter(c => !exportSearch.trim() || [c.fullName,c.operationalZone,c.region,c.phone,c.email,c.status,c.referrer,c.forwardedTo].some(v => String(v || "").toLocaleLowerCase("it").includes(exportSearch.toLocaleLowerCase("it"))))
      .slice()
      .sort((a,b) => {
        const aDate = exportSortMode === "modified" ? activityDate(a) : String(a.createdAt || "");
        const bDate = exportSortMode === "modified" ? activityDate(b) : String(b.createdAt || "");
        const difference = exportSortMode === "chronological" ? aDate.localeCompare(bDate) : bDate.localeCompare(aDate);
        return difference || a.fullName.localeCompare(b.fullName, "it");
      });
  }, [filteredCandidates, exportSearch, exportSortMode, notes]);
  const exportNotesByCandidate = useMemo(() => {
    const grouped = new Map<string,ContactNote[]>();
    for(const note of notes) {
      if(!note.noteText?.trim()) continue;
      grouped.set(note.candidateId,[...(grouped.get(note.candidateId)||[]),note]);
    }
    grouped.forEach(items => items.sort((a,b) => (b.noteDate+"|"+b.createdAt).localeCompare(a.noteDate+"|"+a.createdAt)));
    return grouped;
  },[notes]);
  const toggleExportCandidate = (id:string) => setExportSelected(prev => {
    const next=new Set(prev); if(next.has(id)) next.delete(id); else next.add(id); return next;
  });
  const generateRecruitingExcel = async () => {
    const chosen = exportCandidates.filter(c => exportSelected.has(c.id));
    // Include selected contacts hidden by current filters as well.
    const allChosen = [...chosen,...candidates.filter(c => exportSelected.has(c.id) && !chosen.some(x=>x.id===c.id))];
    if(!allChosen.length) { alert("Seleziona almeno un nominativo."); return; }
    const rows = allChosen.map(c => ({
      gruppo: c.operationalZone || c.region || "",
      nominativo: c.fullName,
      telefono: c.phone || "",
      email: c.email || "",
      comune: c.operationalZone || "",
      stato_label: c.status || "",
      note: (exportNotesByCandidate.get(c.id)||[])
        .filter(n => exportNotesSelected.has(n.id))
        .map(n => n.noteText.trim()).join(" "),
    }));
    const ws=XLSX.utils.json_to_sheet(rows,{header:["gruppo","nominativo","telefono","email","comune","stato_label","note"]});
    ws["!cols"]=[{wch:20},{wch:32},{wch:20},{wch:34},{wch:25},{wch:23},{wch:85}];
    ws["!autofilter"]={ref:`A1:G${rows.length+1}`};
    const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,"Nominativi");
    const stamp=new Date();
    const day=stamp.toLocaleDateString("it-IT");
    if(!ctx){alert("Connessione Supabase non disponibile.");return;}
    const {error}=await ctx.client.from("recruiting_hr_export_reports").insert({
      owner_key:ctx.ownerKey,candidate_ids:allChosen.map(c=>c.id),
      note_ids:[...exportNotesSelected].filter(id=>allChosen.some(c=>(exportNotesByCandidate.get(c.id)||[]).some(n=>n.id===id)))
    });
    if(error){alert("Report NON registrato: "+error.message+" — esportazione annullata.");return;}
    XLSX.writeFile(wb,`Report_nominativi_HR_${stamp.toISOString().slice(0,10)}.xlsx`);
    await refreshExportReports();
    setExportOpen(false);
  };

  const deleteExportReport = async (reportId:string) => {
    const report=exportReports.find(r=>r.id===reportId);
    if(!report || !ctx || !window.confirm(`Eliminare il report del ${new Date(report.createdAt).toLocaleString("it-IT")}? I flag rimarranno solo per gli altri report.`))return;
    const {error}=await ctx.client.from("recruiting_hr_export_reports").delete()
      .eq("id",reportId).eq("owner_key",ctx.ownerKey);
    if(error){alert("Eliminazione non riuscita: "+error.message);return;}
    await refreshExportReports();
  };
  const lockCurrentCandidateListOrder = () => {
    setLockedCandidateOrder(
      filteredCandidates.map((candidate) => candidate.id)
    );
  };

  const hasActiveContactFilters = Boolean(
    nameFilter.trim() ||
      everywhereFilter.trim() ||
      zoneFilter.trim() ||
      phoneFilter.trim() ||
      regionFilters.length > 0 ||
      sectorFilter ||
      sectorOtherFilter ||
      companyFilter ||
      (contactScope === "external" && referrerFilter) ||
      statusFilter ||
      excludedStatusFilters.length > 0 ||
      forwardedToFilter ||
      favoriteFilter ||
      highlightFilter ||
      badgeFilters.length > 0 ||
      calledByMeFilter
  );

  const resetContactFilters = () => {
    setNameFilter("");
    setEverywhereFilter("");
    setZoneFilter("");
    setPhoneFilter("");
    setRegionFilters([]);
    setSectorFilter("");
    setSectorOtherFilter("");
    setCompanyFilter("");
    setReferrerFilter("");
    setStatusFilter("");
    setExcludedStatusFilters([]);
    setForwardedToFilter("");
    setFavoriteFilter("");
    setHighlightFilter("");
    setBadgeFilters([]);
    setCalledByMeFilter("");
  };

  const resetCalendarFilters = () => {
    setCalendarSearchFilter("");
    setCalendarCandidateFilter("");
    setCalendarTypeFilter("");
    setCalendarOriginFilters(["APP", "CRM"]);
    setShowFullGoogleCalendar(false);
  };

  const selectedNotes = useMemo(
    () =>
      notes
        .filter((note) => note.candidateId === selectedCandidateId)
        .sort((a, b) =>
          `${b.noteDate}|${b.createdAt}`.localeCompare(`${a.noteDate}|${a.createdAt}`)
        ),
    [notes, selectedCandidateId]
  );

  const hrSyncNotes = useMemo(
    () => {
      const internalCandidateIds = new Set(
        allCandidates
          .filter((candidate) => candidate.contactScope === "internal")
          .map((candidate) => candidate.id)
      );

      return notes
        .filter(
          (note) =>
            note.hrSyncPending &&
            internalCandidateIds.has(note.candidateId)
        )
        .sort((a, b) =>
          `${b.noteDate}|${b.createdAt}`.localeCompare(
            `${a.noteDate}|${a.createdAt}`
          )
        );
    },
    [notes, allCandidates]
  );

  // Se un nominativo ha già almeno una nota in attesa, quella nota
  // rappresenta anche lo stato corrente da sincronizzare. Non mostriamo
  // quindi un secondo riquadro "STATO DA SINCRONIZZARE" per lo stesso
  // nominativo.
  const pendingHrNoteCandidateIds = useMemo(
    () => new Set(hrSyncNotes.map((note) => note.candidateId)),
    [hrSyncNotes]
  );

  const visibleHrStatusSyncItems = useMemo(
    () => {
      const internalCandidateIds = new Set(
        allCandidates
          .filter((candidate) => candidate.contactScope === "internal")
          .map((candidate) => candidate.id)
      );

      return hrStatusSyncItems.filter(
        (item) =>
          internalCandidateIds.has(item.candidateId) &&
          !pendingHrNoteCandidateIds.has(item.candidateId)
      );
    },
    [
      hrStatusSyncItems,
      pendingHrNoteCandidateIds,
      allCandidates,
    ]
  );

  const hrOutgoingPendingCount =
    hrSyncNotes.length + visibleHrStatusSyncItems.length;
  const hrSyncPendingCount =
    hrIncomingCandidates.length + hrOutgoingPendingCount;

  // Pulisce anche i duplicati storici già presenti nel database:
  // se esiste una nota HR in attesa per il nominativo, l'eventuale
  // riga separata della coda stato è superflua e viene rimossa.
  useEffect(() => {
    if (!ctx || !hrSyncNotes.length || !hrStatusSyncItems.length) return;

    const duplicateCandidateIds = Array.from(
      new Set(
        hrStatusSyncItems
          .filter((item) => pendingHrNoteCandidateIds.has(item.candidateId))
          .map((item) => item.candidateId)
      )
    );

    if (!duplicateCandidateIds.length) return;

    let cancelled = false;

    void (async () => {
      const { error } = await ctx.client
        .from("recruiting_hr_status_sync_queue")
        .delete()
        .eq("owner_key", ctx.ownerKey)
        .in("candidate_id", duplicateCandidateIds);

      if (error) {
        console.error(
          "Errore pulizia duplicati Sala d'attesa HR:",
          error
        );
        return;
      }

      if (!cancelled) {
        const duplicateSet = new Set(duplicateCandidateIds);
        setHrStatusSyncItems((current) =>
          current.filter(
            (item) => !duplicateSet.has(item.candidateId)
          )
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    ctx,
    hrSyncNotes,
    hrStatusSyncItems,
    pendingHrNoteCandidateIds,
  ]);

  const selectedFutureEvents = useMemo(
    () =>
      events
        .filter(
          (event) =>
            event.candidateId === selectedCandidateId &&
            event.eventDate >= localDateKey() &&
            !event.completed
        )
        .sort((a, b) =>
          `${a.eventDate}|${a.eventTime}`.localeCompare(`${b.eventDate}|${b.eventTime}`)
        ),
    [events, selectedCandidateId]
  );

  const saveStatusDefinition = async (
    code: string,
    label: string,
    colorKey: string,
    sortOrder: number
  ) => {
    if (!ctx) return false;

    const { error } = await ctx.client
      .from("recruiting_statuses")
      .upsert(
        {
          owner_key: ctx.ownerKey,
          code,
          label,
          color_key: colorKey,
          sort_order: sortOrder,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "owner_key,code" }
      );

    if (error) {
      setMessage("Errore nel salvataggio dello stato: " + error.message);
      return false;
    }

    await loadAll(ctx);
    return true;
  };

  const addCustomStatus = async () => {
    if (!ctx) return;

    const label = newStatusLabel.trim().toLocaleUpperCase("it");
    if (!label) {
      setMessage("Scrivi il nome del nuovo stato.");
      return;
    }

    let code = normalizeStatusCode(label);
    const existingCodes = new Set(statusDefinitions.map((item) => item.code));
    if (existingCodes.has(code)) {
      code = `${code}_${Date.now().toString().slice(-5)}`;
    }

    const nextSort =
      Math.max(100, ...statusDefinitions.map((item) => item.sortOrder)) + 10;

    const saved = await saveStatusDefinition(
      code,
      label,
      newStatusColorKey,
      nextSort
    );
    if (!saved) return;

    setNewStatusLabel("");
    setNewStatusColorKey("slate");
    setMessage("Nuovo stato aggiunto.");
  };

  const startEditStatus = (status: {
    code: string;
    label: string;
    colorKey: string;
  }) => {
    setEditingStatusCode(status.code);
    setEditingStatusLabel(status.label);
    setEditingStatusColorKey(status.colorKey);
  };

  const cancelEditStatus = () => {
    setEditingStatusCode(null);
    setEditingStatusLabel("");
    setEditingStatusColorKey("slate");
  };

  const saveEditedStatus = async (status: {
    code: string;
    sortOrder: number;
  }) => {
    const label = editingStatusLabel.trim().toLocaleUpperCase("it");
    if (!label) {
      setMessage("Il nome dello stato non può essere vuoto.");
      return;
    }

    const saved = await saveStatusDefinition(
      status.code,
      label,
      editingStatusColorKey,
      status.sortOrder
    );
    if (!saved) return;

    cancelEditStatus();
    setMessage("Stato modificato.");
  };

  const deleteStatusDefinition = async (status: {
    code: string;
    label: string;
    colorKey: string;
    sortOrder: number;
  }) => {
    if (!ctx) return;
    if (statusDefinitions.length <= 1) {
      setMessage("Deve rimanere almeno uno stato disponibile.");
      return;
    }

    const affectedCount = candidates.filter(
      (candidate) => candidate.status === status.code
    ).length;
    const replacement =
      statusDefinitions.find(
        (item) => item.code === "DA_CHIAMARE" && item.code !== status.code
      ) ||
      statusDefinitions.find((item) => item.code !== status.code);

    if (!replacement) {
      setMessage("Non è possibile eliminare l'ultimo stato disponibile.");
      return;
    }

    const confirmation = affectedCount
      ? `Eliminare lo stato "${status.label}"? I ${affectedCount} contatti che lo usano passeranno automaticamente a "${replacement.label}".`
      : `Eliminare lo stato "${status.label}"?`;

    if (!await confirmAction(confirmation)) return;

    setBusy(true);
    try {
      if (affectedCount) {
        const { error: candidatesError } = await ctx.client
          .from("recruiting_candidates")
          .update({
            contact_status: replacement.code,
            updated_at: new Date().toISOString(),
          })
          .eq("owner_key", ctx.ownerKey)
          .eq("contact_scope", contactScope)
          .eq("contact_status", status.code);

        if (candidatesError) throw candidatesError;
      }

      const isBuiltIn = CANDIDATE_STATUS_OPTIONS.some(
        ([code]) => code === status.code
      );

      if (isBuiltIn) {
        const { error } = await ctx.client
          .from("recruiting_statuses")
          .upsert(
            {
              owner_key: ctx.ownerKey,
              code: status.code,
              label: status.label,
              color_key: "__deleted__",
              sort_order: status.sortOrder,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "owner_key,code" }
          );
        if (error) throw error;
      } else {
        const { error } = await ctx.client
          .from("recruiting_statuses")
          .delete()
          .eq("owner_key", ctx.ownerKey)
          .eq("code", status.code);
        if (error) throw error;
      }

      if (statusFilter === status.code) setStatusFilter("");
      if (editingStatusCode === status.code) cancelEditStatus();

      await loadAll(ctx);
      setMessage("Stato eliminato.");
    } catch (error: any) {
      setMessage(
        "Errore nell'eliminazione dello stato: " +
          (error?.message || error)
      );
    } finally {
      setBusy(false);
    }
  };

  const clearWaitingRoomNew = async (candidateId: string) => {
    if (!ctx) return false;

    const { error } = await ctx.client
      .from("recruiting_candidates")
      .update({ waiting_room_new: false })
      .eq("id", candidateId)
      .eq("owner_key", ctx.ownerKey);

    if (error) {
      setMessage(
        "La modifica è stata salvata, ma non sono riuscito a togliere l'evidenza NUOVO: " +
          error.message
      );
      return false;
    }

    setCandidates((current) =>
      current.map((item) =>
        item.id === candidateId
          ? { ...item, waitingRoomNew: false }
          : item
      )
    );
    setAllCandidates((current) =>
      current.map((item) =>
        item.id === candidateId
          ? { ...item, waitingRoomNew: false }
          : item
      )
    );

    return true;
  };

  const toggleCandidateFavorite = async (
    candidate: Candidate
  ) => {
    if (!ctx) return;

    const nextValue = !candidate.isFavorite;

    setCandidates((current) =>
      current.map((item) =>
        item.id === candidate.id
          ? { ...item, isFavorite: nextValue }
          : item
      )
    );
    setAllCandidates((current) =>
      current.map((item) =>
        item.id === candidate.id
          ? { ...item, isFavorite: nextValue }
          : item
      )
    );

    try {
      const { error } = await ctx.client
        .from("recruiting_candidates")
        .update({
          is_favorite: nextValue,
          updated_at: new Date().toISOString(),
        })
        .eq("id", candidate.id)
        .eq("owner_key", ctx.ownerKey);

      if (error) throw error;

      setMessage(
        nextValue
          ? "Contatto aggiunto ai preferiti."
          : "Contatto rimosso dai preferiti."
      );
    } catch (error: any) {
      setCandidates((current) =>
        current.map((item) =>
          item.id === candidate.id
            ? { ...item, isFavorite: candidate.isFavorite }
            : item
        )
      );
      setAllCandidates((current) =>
        current.map((item) =>
          item.id === candidate.id
            ? { ...item, isFavorite: candidate.isFavorite }
            : item
        )
      );
      setMessage(
        "Errore nel salvataggio del preferito: " +
          (error?.message || error)
      );
    }
  };

  const [missedCallSaving,setMissedCallSaving]=useState(false);
  const [moodNoteEditor,setMoodNoteEditor]=useState<{id:Candidate["id"];name:string;text:string;original:string;error?:string;loading:boolean}|null>(null);
  const [moodNoteSaving,setMoodNoteSaving]=useState(false);
  const openMoodNote=async(candidate:Candidate)=>{
    if(!ctx)return;
    setMoodNoteEditor({id:candidate.id,name:candidate.fullName,text:"",original:"",loading:true});
    try{
      const {data,error}=await ctx.client.from("recruiting_candidates").select("contact_mood_note").eq("id",candidate.id).eq("owner_key",ctx.ownerKey).single();
      if(error)throw error;
      const text=String(data?.contact_mood_note||"");
      setMoodNoteEditor(prev=>prev?.id===candidate.id?{...prev,text,original:text,loading:false}:prev);
    }catch(error:any){setMoodNoteEditor(prev=>prev?.id===candidate.id?{...prev,loading:false,error:String(error?.message||error)}:prev);}
  };
  const saveMoodNote=async()=>{
    if(!ctx||!moodNoteEditor||moodNoteSaving)return;
    setMoodNoteSaving(true);
    try{
      const {data,error}=await ctx.client.from("recruiting_candidates").update({contact_mood_note:moodNoteEditor.text}).eq("id",moodNoteEditor.id).eq("owner_key",ctx.ownerKey).select("id").single();
      if(error||!data)throw error||new Error("Salvataggio non riuscito");
      setMoodNoteEditor(null);
    }catch(error:any){setMoodNoteEditor(prev=>prev?{...prev,error:String(error?.message||error)}:prev);}
    finally{setMoodNoteSaving(false);}
  };

  const [moodSaving,setMoodSaving]=useState(false);
  const saveContactMood=async(candidate:Candidate,mood:"none"|"happy"|"sad")=>{if(!ctx||moodSaving)return;setMoodSaving(true);try{const {data,error}=await ctx.client.from("recruiting_candidates").update({contact_mood:mood}).eq("id",candidate.id).eq("owner_key",ctx.ownerKey).select("id").single();if(error||!data)throw error||new Error("Contatto non aggiornato");setCandidates(current=>current.map(item=>item.id===candidate.id?{...item,contactMood:mood}:item));setAllCandidates(current=>current.map(item=>item.id===candidate.id?{...item,contactMood:mood}:item));}catch(error:any){setMessage("Errore nel salvataggio faccina: "+(error?.message||error));}finally{setMoodSaving(false);}};
  const toggleMissedCall=async(candidate:Candidate)=>{if(!ctx||missedCallSaving)return;setMissedCallSaving(true);const next=!candidate.missedCall;try{const {data,error}=await ctx.client.from("recruiting_candidates").update({missed_call:next}).eq("id",candidate.id).eq("owner_key",ctx.ownerKey).select("id").single();if(error||!data)throw error||new Error("Contatto non aggiornato");setCandidates(current=>current.map(item=>item.id===candidate.id?{...item,missedCall:next}:item));setAllCandidates(current=>current.map(item=>item.id===candidate.id?{...item,missedCall:next}:item));}catch(error:any){setMessage("Errore nel salvataggio chiamata senza risposta: "+(error?.message||error));}finally{setMissedCallSaving(false);}};
  const toggleCandidateHighlight=async(candidate:Candidate)=>{
    if(!ctx)return;
    const nextValue=!candidate.isHighlighted;
    setCandidates(current=>current.map(item=>item.id===candidate.id?{...item,isHighlighted:nextValue}:item));
    setAllCandidates(current=>current.map(item=>item.id===candidate.id?{...item,isHighlighted:nextValue}:item));
    try{
      const {error}=await ctx.client.from("recruiting_candidates")
        .update({is_highlighted:nextValue,updated_at:new Date().toISOString()})
        .eq("id",candidate.id).eq("owner_key",ctx.ownerKey);
      if(error)throw error;
      setMessage(nextValue?"Contatto evidenziato con il fulmine.":"Evidenza fulmine rimossa.");
    }catch(error:any){
      setCandidates(current=>current.map(item=>item.id===candidate.id?{...item,isHighlighted:candidate.isHighlighted}:item));
      setAllCandidates(current=>current.map(item=>item.id===candidate.id?{...item,isHighlighted:candidate.isHighlighted}:item));
      setMessage("Errore nel salvataggio dell'evidenza: "+(error?.message||error));
    }
  };

  const updateCandidateStatus = async (
    candidate: Candidate,
    status: CandidateStatus
  ) => {
    if (!ctx) return false;
    if (candidate.status === status) return true;

    const previousStatus = candidate.status;
    const previousWaitingRoomNew = candidate.waitingRoomNew;

    setCandidates((current) =>
      current.map((item) =>
        item.id === candidate.id
          ? { ...item, status, waitingRoomNew: false }
          : item
      )
    );
    setAllCandidates((current) =>
      current.map((item) =>
        item.id === candidate.id
          ? { ...item, status, waitingRoomNew: false }
          : item
      )
    );

    try {
      const { error } = await ctx.client
        .from("recruiting_candidates")
        .update({
          contact_status: status,
          waiting_room_new: false,
          updated_at: new Date().toISOString(),
        })
        .eq("id", candidate.id);

      if (error) throw error;
      return true;
    } catch (error: any) {
      setCandidates((current) =>
        current.map((item) =>
          item.id === candidate.id
            ? {
                ...item,
                status: previousStatus,
                waitingRoomNew: previousWaitingRoomNew,
              }
            : item
        )
      );
      setAllCandidates((current) =>
        current.map((item) =>
          item.id === candidate.id
            ? {
                ...item,
                status: previousStatus,
                waitingRoomNew: previousWaitingRoomNew,
              }
            : item
        )
      );
      setMessage(
        "Errore nell'aggiornamento dello stato: " + (error?.message || error)
      );
      return false;
    }
  };

  const updateCandidateStatusFromList = async (
    candidate: Candidate,
    status: CandidateStatus
  ) => {
    if (!ctx) return false;
    if (candidate.status === status) return true;

    if (candidate.contactScope === "external") {
      const updated = await updateCandidateStatus(
        candidate,
        status
      );

      if (updated) {
        setMessage("Stato salvato.");
      }

      return updated;
    }

    const hasPendingHrNote = notes.some(
      (note) =>
        note.candidateId === candidate.id &&
        note.hrSyncPending
    );

    const existingStatusItem = hrStatusSyncItems.find(
      (item) => item.candidateId === candidate.id
    );

    if (hasPendingHrNote) {
      const updated = await updateCandidateStatus(
        candidate,
        status
      );

      if (!updated) return false;

      // Se esiste già una NOTA DA SINCRONIZZARE, quella è l'unico
      // riquadro che deve rimanere in Sala d'attesa. Il badge stato della
      // nota usa lo stato corrente del nominativo, quindi si aggiorna
      // automaticamente. Eventuali riquadri stato separati vengono rimossi.
      if (existingStatusItem) {
        try {
          const { error } = await ctx.client
            .from("recruiting_hr_status_sync_queue")
            .delete()
            .eq("owner_key", ctx.ownerKey)
            .eq("candidate_id", candidate.id);

          if (error) throw error;

          setHrStatusSyncItems((current) =>
            current.filter(
              (item) => item.candidateId !== candidate.id
            )
          );
        } catch (error: any) {
          setMessage(
            "Stato aggiornato, ma non sono riuscito a rimuovere il riquadro stato duplicato dalla Sala d'attesa HR: " +
              (error?.message || error)
          );
          return true;
        }
      }

      setMessage(
        "Stato aggiornato nel riquadro della nota già presente in Sala d'attesa HR."
      );
      return true;
    }

    let insertedQueueId = "";
    let previousQueuedStatus = "";

    try {
      if (existingStatusItem) {
        previousQueuedStatus = existingStatusItem.newStatus;

        const { error } = await ctx.client
          .from("recruiting_hr_status_sync_queue")
          .update({
            new_status: status,
          })
          .eq("id", existingStatusItem.id)
          .eq("owner_key", ctx.ownerKey);

        if (error) throw error;

        setHrStatusSyncItems((current) =>
          current.map((item) =>
            item.id === existingStatusItem.id
              ? { ...item, newStatus: status }
              : item
          )
        );
      } else {
        const { data, error } = await ctx.client
          .from("recruiting_hr_status_sync_queue")
          .insert({
            owner_key: ctx.ownerKey,
            candidate_id: candidate.id,
            previous_status: candidate.status,
            new_status: status,
          })
          .select("id,created_at")
          .single();

        if (error) throw error;

        insertedQueueId = String(data.id);

        setHrStatusSyncItems((current) => [
          ...current,
          {
            id: insertedQueueId,
            candidateId: candidate.id,
            previousStatus: candidate.status,
            newStatus: status,
            createdAt: String(
              data.created_at || new Date().toISOString()
            ),
          },
        ]);
      }
    } catch (error: any) {
      setMessage(
        "Errore nell'aggiunta dello stato alla Sala d'attesa HR: " +
          (error?.message || error)
      );
      return false;
    }

    const updated = await updateCandidateStatus(
      candidate,
      status
    );

    if (!updated) {
      if (insertedQueueId) {
        await ctx.client
          .from("recruiting_hr_status_sync_queue")
          .delete()
          .eq("id", insertedQueueId)
          .eq("owner_key", ctx.ownerKey);

        setHrStatusSyncItems((current) =>
          current.filter((item) => item.id !== insertedQueueId)
        );
      } else if (existingStatusItem) {
        await ctx.client
          .from("recruiting_hr_status_sync_queue")
          .update({
            new_status: previousQueuedStatus,
          })
          .eq("id", existingStatusItem.id)
          .eq("owner_key", ctx.ownerKey);

        setHrStatusSyncItems((current) =>
          current.map((item) =>
            item.id === existingStatusItem.id
              ? {
                  ...item,
                  newStatus: previousQueuedStatus,
                }
              : item
          )
        );
      }
      return false;
    }

    setMessage(
      "Stato aggiornato e aggiunto agli STATI DA SINCRONIZZARE in Sala d'attesa HR."
    );

    return true;
  };

  const confirmNoteStatus = async (sendToHr = false) => {
    if (!selectedCandidate || !ctx || !noteStatusDraft) return;

    const shouldSyncHr =
      sendToHr && selectedCandidate.contactScope !== "external";
    const previousStatus = selectedCandidate.status;
    const nextStatus = noteStatusDraft;

    if (previousStatus === nextStatus) {
      if (shouldSyncHr) {
        setMessage(
          "Lo stato selezionato è già attivo: nessuno stato è stato aggiunto alla sincronizzazione HR."
        );
      }
      setNoteStatusDraft(nextStatus);
      return;
    }

    let queueId = "";

    if (shouldSyncHr) {
      setBusy(true);
      try {
        const { data, error } = await ctx.client
          .from("recruiting_hr_status_sync_queue")
          .insert({
            owner_key: ctx.ownerKey,
            candidate_id: selectedCandidate.id,
            previous_status: previousStatus,
            new_status: nextStatus,
          })
          .select("id")
          .single();

        if (error) throw error;
        queueId = String(data.id);
      } catch (error: any) {
        setMessage(
          "Errore nell'aggiunta dello stato alla sincronizzazione HR: " +
            (error?.message || error)
        );
        setBusy(false);
        return;
      }
    }

    const updated = await updateCandidateStatus(
      selectedCandidate,
      nextStatus
    );

    if (!updated) {
      if (queueId) {
        await ctx.client
          .from("recruiting_hr_status_sync_queue")
          .delete()
          .eq("id", queueId);
      }
      setBusy(false);
      return;
    }

    setNoteStatusDraft(nextStatus);

    if (shouldSyncHr) {
      try {
        await loadAll(ctx);
      } catch (error) {
        console.error("HR STATUS QUEUE REFRESH ERROR:", error);
      }
      setMessage(
        "Stato aggiornato e aggiunto agli STATI DA SINCRONIZZARE SU HR SPECIALIST."
      );
      setBusy(false);
    } else if (selectedCandidate.contactScope === "external") {
      setMessage("Stato salvato.");
    }
  };

  const updateCandidateForwardedTo = async (
    candidate: Candidate,
    forwardedTo: string
  ) => {
    if (!ctx) return;

    const nextValue = forwardedTo.trim();
    const previousValue = candidate.forwardedTo;
    const previousWaitingRoomNew = candidate.waitingRoomNew;

    if (nextValue === previousValue) return;

    setCandidates((current) =>
      current.map((item) =>
        item.id === candidate.id
          ? {
              ...item,
              forwardedTo: nextValue,
              waitingRoomNew: false,
            }
          : item
      )
    );
    setAllCandidates((current) =>
      current.map((item) =>
        item.id === candidate.id
          ? {
              ...item,
              forwardedTo: nextValue,
              waitingRoomNew: false,
            }
          : item
      )
    );

    try {
      const { error } = await ctx.client
        .from("recruiting_candidates")
        .update({
          forwarded_to: nextValue,
          waiting_room_new: false,
          updated_at: new Date().toISOString(),
        })
        .eq("id", candidate.id);

      if (error) throw error;
    } catch (error: any) {
      setCandidates((current) =>
        current.map((item) =>
          item.id === candidate.id
            ? {
                ...item,
                forwardedTo: previousValue,
                waitingRoomNew: previousWaitingRoomNew,
              }
            : item
        )
      );
      setAllCandidates((current) =>
        current.map((item) =>
          item.id === candidate.id
            ? {
                ...item,
                forwardedTo: previousValue,
                waitingRoomNew: previousWaitingRoomNew,
              }
            : item
        )
      );
      setMessage(
        "Errore nel salvataggio del destinatario: " +
          (error?.message || error)
      );
    }
  };

  const beginNewForwardedRecipient = (candidateId: string) => {
    setForwardedNewCandidateId(candidateId);
    setForwardedNewName("");
  };

  const saveNewForwardedRecipient = async (candidate: Candidate) => {
    const value = forwardedNewName.trim();
    if (!value) {
      setMessage("Scrivi il nome a cui hai inoltrato il contatto.");
      return;
    }

    await updateCandidateForwardedTo(candidate, value);
    setForwardedNewCandidateId(null);
    setForwardedNewName("");
  };

  const openForwardedRecipientManager = (candidateId: string) => {
    setForwardedNewCandidateId(null);
    setForwardedNewName("");
    setForwardedEditingOriginalName("");
    setForwardedEditingName("");
    setForwardedManagerCandidateId(candidateId);
  };

  const closeForwardedRecipientManager = () => {
    setForwardedManagerCandidateId(null);
    setForwardedEditingOriginalName("");
    setForwardedEditingName("");
  };

  const renameForwardedRecipient = async () => {
    if (!ctx) return;

    const previousName = forwardedEditingOriginalName.trim();
    const nextName = forwardedEditingName.trim();

    if (!previousName || !nextName) {
      setMessage("Scrivi il nuovo nome.");
      return;
    }

    if (previousName === nextName) {
      setForwardedEditingOriginalName("");
      setForwardedEditingName("");
      return;
    }

    setBusy(true);
    try {
      const { error } = await ctx.client
        .from("recruiting_candidates")
        .update({ forwarded_to: nextName })
        .eq("owner_key", ctx.ownerKey)
        .eq("contact_scope", contactScope)
        .eq("forwarded_to", previousName);

      if (error) throw error;

      setForwardedEditingOriginalName("");
      setForwardedEditingName("");
      await loadAll(ctx);
      setMessage(
        `Suggerimento modificato: ${previousName} → ${nextName}.`
      );
    } catch (error: any) {
      setMessage(
        "Errore nella modifica del suggerimento: " +
          (error?.message || error)
      );
    } finally {
      setBusy(false);
    }
  };

  const deleteForwardedRecipient = async (name: string) => {
    if (!ctx) return;

    if (
      !await confirmAction(
        `Eliminare "${name}" dai suggerimenti INOLTRATO A? Verrà rimosso anche dalle schede che lo utilizzano.`
      )
    ) {
      return;
    }

    setBusy(true);
    try {
      const { error } = await ctx.client
        .from("recruiting_candidates")
        .update({ forwarded_to: "" })
        .eq("owner_key", ctx.ownerKey)
        .eq("contact_scope", contactScope)
        .eq("forwarded_to", name);

      if (error) throw error;

      if (forwardedEditingOriginalName === name) {
        setForwardedEditingOriginalName("");
        setForwardedEditingName("");
      }

      await loadAll(ctx);
      setMessage(`Suggerimento "${name}" eliminato.`);
    } catch (error: any) {
      setMessage(
        "Errore nell'eliminazione del suggerimento: " +
          (error?.message || error)
      );
    } finally {
      setBusy(false);
    }
  };

  const openCandidateFullDetails = (candidateId: string) => {
    setContactEditMode(false);
    selectedCandidateIdRef.current = candidateId;
    setSelectedCandidateId(candidateId);

    window.setTimeout(() => {
      document
        .getElementById("recruiting-contact-detail")
        ?.scrollIntoView({
          behavior: "auto",
          block: "start",
        });
    }, 0);
  };

  const autofillEditGeography = async (zoneValue: string) => {
    const zone = zoneValue.trim();
    if (!zone) {
      setEditProvinceCode("");
      setEditRegion("");
      return;
    }

    try {
      const geo = await geocodeRecruitingCandidateZone(zone);
      if (geo.provinceCode) {
        setEditProvinceCode(geo.provinceCode);
      }
      if (geo.region) {
        setEditRegion(geo.region);
      }
    } catch (error) {
      console.warn("AUTO GEOGRAPHY ERROR:", error);
    }
  };

  const createCandidate = async (forceDuplicate = false) => {
    if (!ctx) return;
    if (!newName.trim()) {
      setMessage("Inserisci nome e cognome.");
      return;
    }

    if (!forceDuplicate) {
      const normalizedName = normalizeCandidateName(newName);
      const duplicates = candidates.filter(
        (candidate) =>
          normalizeCandidateName(candidate.fullName) === normalizedName
      );

      if (duplicates.length) {
        setDuplicateCandidates(duplicates);
        return;
      }
    }

    setDuplicateCandidates([]);

    const resolvedNewSector = newSectorEnergy
      ? ""
      : newSectorChoice === "__ALTRO__"
        ? newSectorOther.trim()
        : newSectorChoice.trim();

    const resolvedNewCompany = newSectorEnergy
      ? (newCompanyName || newCompanyChoice).trim()
      : "";

    if (newSectorEnergy && !resolvedNewCompany) {
      setMessage(
        contactScope === "external"
          ? "Per salvare il contatto esterno seleziona un'azienda energia oppure aggiungine una nuova."
          : "Seleziona un'azienda oppure aggiungine una nuova."
      );
      return;
    }

    if (!newSectorEnergy && !resolvedNewSector) {
      setMessage(
        contactScope === "external"
          ? "Per salvare il contatto esterno seleziona un settore oppure aggiungine uno nuovo."
          : "Seleziona un settore oppure aggiungine uno nuovo."
      );
      return;
    }

    setBusy(true);
    try {
      let geography = {
        provinceCode: "",
        region: "",
        latitude: null as number | null,
        longitude: null as number | null,
      };

      if (newZone.trim()) {
        try {
          const geo = await geocodeRecruitingCandidateZone(newZone.trim());
          geography = {
            provinceCode: geo.provinceCode || "",
            region: geo.region || "",
            latitude:
              geo.latitude !== null && Number.isFinite(geo.latitude)
                ? geo.latitude
                : null,
            longitude:
              geo.longitude !== null && Number.isFinite(geo.longitude)
                ? geo.longitude
                : null,
          };
        } catch (error) {
          console.warn("NEW CANDIDATE GEOGRAPHY ERROR:", error);
        }
      }

      const { data, error } = await ctx.client
        .from("recruiting_candidates")
        .insert({
          owner_key: ctx.ownerKey,
          contact_scope: contactScope,
          full_name: newName.trim().toLocaleUpperCase("it"),
          operational_zone: newZone.trim().toLocaleUpperCase("it"),
          sector_energy: newSectorEnergy,
          sector_other: resolvedNewSector,
          company_name: resolvedNewCompany,
          referrer:
            contactScope === "external"
              ? newReferrer.trim()
              : "",
          phone: newPhone.trim(),
          email: newEmail.trim(),
          contact_status: "DA_CHIAMARE",
          forwarded_to: "",
          province_code: geography.provinceCode,
          region: geography.region,
          latitude: geography.latitude,
          longitude: geography.longitude,
        })
        .select("id")
        .single();

      if (error) throw error;

      setNewName("");
      setNewZone("");
      setNewSectorEnergy(true);
      setNewSectorChoice("");
      setNewSectorOther("");
      setNewCompanyChoice("");
      setNewCompanyName("");
      setNewPhone("");
      setNewEmail("");
      setNewReferrer("");
      setDuplicateCandidates([]);
      setShowNewContact(false);
      await loadAll(ctx);
      setSelectedCandidateId(String(data.id));
      setMessage(
        contactScope === "external"
          ? "Nuovo contatto esterno inserito."
          : "Nuovo contatto inserito."
      );
    } catch (error: any) {
      setMessage("Errore nell'inserimento del contatto: " + (error?.message || error));
    } finally {
      setBusy(false);
    }
  };

  const saveCandidate = async () => {
    if (!ctx || !selectedCandidate) return;
    if (!editName.trim()) {
      setMessage("Nome e cognome non possono essere vuoti.");
      return;
    }

    const resolvedEditCompany = editSectorEnergy
      ? (editCompanyName || editCompanyChoice).trim()
      : "";

    if (editSectorEnergy && !resolvedEditCompany) {
      setMessage("Seleziona un'azienda oppure aggiungine una nuova.");
      return;
    }

    const nextName = editName.trim().toLocaleUpperCase("it");
    const nextZone = editZone.trim().toLocaleUpperCase("it");
    const nextSectorOther = editSectorEnergy
      ? ""
      : editSectorOther === "__ALTRO__"
        ? editSectorCustom.trim()
        : editSectorOther.trim();
    const nextPhone = editPhone.trim();
    const nextEmail = editEmail.trim();
    const nextReferrer =
      selectedCandidate.contactScope === "external"
        ? editReferrer.trim()
        : "";

    const hasMeaningfulChanges =
      nextName !== selectedCandidate.fullName ||
      nextZone !== selectedCandidate.operationalZone ||
      normalizeProvinceCode(editProvinceCode) !==
        selectedCandidate.provinceCode ||
      normalizeItalianRegion(
        editRegion || regionFromProvinceCode(editProvinceCode)
      ) !== selectedCandidate.region ||
      editSectorEnergy !== selectedCandidate.sectorEnergy ||
      nextSectorOther !== selectedCandidate.sectorOther ||
      resolvedEditCompany !== selectedCandidate.companyName ||
      nextPhone !== selectedCandidate.phone ||
      nextEmail !== selectedCandidate.email ||
      nextReferrer !== selectedCandidate.referrer;

    setBusy(true);
    try {
      let nextLatitude = selectedCandidate.latitude;
      let nextLongitude = selectedCandidate.longitude;
      let nextProvinceCode = normalizeProvinceCode(editProvinceCode);
      let nextRegion =
        editRegion || regionFromProvinceCode(editProvinceCode);

      const zoneChanged =
        normalizePlaceName(editZone) !==
        normalizePlaceName(selectedCandidate.operationalZone);

      if (
        editZone.trim() &&
        (zoneChanged ||
          nextLatitude === null ||
          nextLongitude === null)
      ) {
        try {
          const geo = await geocodeRecruitingCandidateZone(
            editZone.trim(),
            editProvinceCode,
            editRegion
          );
          if (
            geo.latitude !== null &&
            geo.longitude !== null &&
            Number.isFinite(geo.latitude) &&
            Number.isFinite(geo.longitude)
          ) {
            nextLatitude = geo.latitude;
            nextLongitude = geo.longitude;
          }
          if (geo.provinceCode) nextProvinceCode = geo.provinceCode;
          if (geo.region) nextRegion = geo.region;
        } catch (error) {
          console.warn("EDIT CANDIDATE GEOGRAPHY ERROR:", error);
        }
      }

      const { error } = await ctx.client
        .from("recruiting_candidates")
        .update({
          full_name: nextName,
          operational_zone: nextZone,
          province_code: nextProvinceCode,
          region: nextRegion,
          latitude: nextLatitude,
          longitude: nextLongitude,
          sector_energy: editSectorEnergy,
          sector_other: nextSectorOther,
          company_name: resolvedEditCompany,
          phone: nextPhone,
          email: nextEmail,
          referrer: nextReferrer,
          waiting_room_new:
            selectedCandidate.waitingRoomNew && hasMeaningfulChanges
              ? false
              : selectedCandidate.waitingRoomNew,
          updated_at: new Date().toISOString(),
        })
        .eq("id", selectedCandidate.id);

      if (error) throw error;
      await loadAll(ctx);
      setContactEditMode(false);
      setMessage("Scheda contatto aggiornata.");
    } catch (error: any) {
      setMessage("Errore nel salvataggio: " + (error?.message || error));
    } finally {
      setBusy(false);
    }
  };

  const deleteCandidate = async (allowReimport: boolean) => {
    if (!ctx || !selectedCandidate) return;

    const candidateName = selectedCandidate.fullName;
    setDeleteCandidatePromptOpen(false);
    setBusy(true);

    try {
      const { data, error } = await ctx.client.rpc(
        "recruiting_delete_candidate",
        {
          p_candidate_id: selectedCandidate.id,
          p_allow_reimport: allowReimport,
        }
      );

      if (error) throw error;

      setSelectedCandidateId(null);
      await loadAll(ctx);

      if (allowReimport && data?.reimport_enabled) {
        setMessage(
          `${candidateName} eliminato. Alla prossima sincronizzazione HR potrà tornare in SALA D'ATTESA come nuovo nominativo da importare.`
        );
      } else if (allowReimport) {
        setMessage(
          `${candidateName} eliminato. Non risultava collegato a un nominativo importato da HR, quindi non c'è una reimportazione automatica da riattivare.`
        );
      } else {
        setMessage(
          `${candidateName} eliminato definitivamente: non verrà riproposto dalla sincronizzazione HR.`
        );
      }
    } catch (error: any) {
      setMessage(
        "Errore nell'eliminazione: " + (error?.message || error)
      );
    } finally {
      setBusy(false);
    }
  };

  const addNote = async (sendToHr = false) => {
    if (!ctx || !selectedCandidate) return;
    const shouldSyncHr =
      sendToHr && selectedCandidate.contactScope !== "external";
    if (!noteText.trim()) {
      setMessage("Scrivi la nota prima di salvarla.");
      return;
    }

    lockCurrentCandidateListOrder();
    setBusy(true);
    try {
      const { error } = await ctx.client.from("recruiting_notes").insert({
        owner_key: ctx.ownerKey,
        candidate_id: selectedCandidate.id,
        note_date: noteDate,
        note_text: noteText.trim(),
        called_by_me: noteCalledByMe,
        hr_sync_pending: shouldSyncHr,
      });
      if (error) throw error;

      await clearWaitingRoomNew(selectedCandidate.id);

      setNoteText("");
      setNoteDate(localDateKey());
      setNoteCalledByMe(true);
      setNoteStatusDraft(
        selectedCandidate.status || "DA_CHIAMARE"
      );
      await loadAll(ctx);
      setMessage(
        shouldSyncHr
          ? "Nota aggiunta e inserita nelle NOTE DA SINCRONIZZARE SU HR SPECIALIST."
          : "Nota salvata."
      );
    } catch (error: any) {
      setMessage("Errore nel salvataggio della nota: " + (error?.message || error));
    } finally {
      setBusy(false);
    }
  };

  const addNoteAndStatusToHr = async () => {
    if (!ctx || !selectedCandidate) return;

    if (selectedCandidate.contactScope === "external") {
      await addNote(false);
      return;
    }

    if (!noteText.trim()) {
      setMessage("Scrivi la nota prima di salvarla.");
      return;
    }

    const previousStatus =
      selectedCandidate.status || "DA_CHIAMARE";
    const nextStatus =
      noteStatusDraft || previousStatus;

    lockCurrentCandidateListOrder();
    setBusy(true);

    let insertedNoteId = "";
    let insertedStatusQueueId = "";

    try {
      // 1. La nota viene salvata normalmente e marcata come da
      // sincronizzare su HR.
      const { data: noteData, error: noteError } = await ctx.client
        .from("recruiting_notes")
        .insert({
          owner_key: ctx.ownerKey,
          candidate_id: selectedCandidate.id,
          note_date: noteDate,
          note_text: noteText.trim(),
          called_by_me: noteCalledByMe,
          hr_sync_pending: true,
        })
        .select("id")
        .single();

      if (noteError) throw noteError;
      insertedNoteId = String(noteData.id);

      // 2. Inserisce SEMPRE anche lo stato scelto nella coda HR.
      // Anche se coincide già con lo stato corrente, il pulsante specifico
      // serve proprio a ricordare all'utente di sincronizzare entrambi.
      const { data: queueData, error: queueError } =
        await ctx.client
          .from("recruiting_hr_status_sync_queue")
          .insert({
            owner_key: ctx.ownerKey,
            candidate_id: selectedCandidate.id,
            previous_status: previousStatus,
            new_status: nextStatus,
          })
          .select("id")
          .single();

      if (queueError) throw queueError;
      insertedStatusQueueId = String(queueData.id);

      // 3. Aggiorna anche lo stato effettivo della scheda.
      const statusUpdated = await updateCandidateStatus(
        selectedCandidate,
        nextStatus
      );

      if (!statusUpdated) {
        if (insertedStatusQueueId) {
          await ctx.client
            .from("recruiting_hr_status_sync_queue")
            .delete()
            .eq("id", insertedStatusQueueId);
        }
        if (insertedNoteId) {
          await ctx.client
            .from("recruiting_notes")
            .delete()
            .eq("id", insertedNoteId);
        }
        return;
      }

      await clearWaitingRoomNew(selectedCandidate.id);

      setNoteText("");
      setNoteDate(localDateKey());
      setNoteCalledByMe(true);
      setNoteStatusDraft(nextStatus);

      try {
        await loadAll(ctx);
      } catch (refreshError) {
        console.error(
          "NOTE + STATUS HR REFRESH ERROR:",
          refreshError
        );
      }

      setMessage(
        "Nota e stato aggiunti alla sincronizzazione HR: troverai entrambi in NOTE E STATI DA SINCRONIZZARE SU HR SPECIALIST."
      );
    } catch (error: any) {
      // Se una delle due registrazioni non riesce, evita di lasciare
      // una sincronizzazione incompleta.
      if (insertedStatusQueueId) {
        await ctx.client
          .from("recruiting_hr_status_sync_queue")
          .delete()
          .eq("id", insertedStatusQueueId);
      }
      if (insertedNoteId) {
        await ctx.client
          .from("recruiting_notes")
          .delete()
          .eq("id", insertedNoteId);
      }

      setMessage(
        "Errore nel salvataggio di nota e stato per HR: " +
          (error?.message || error)
      );
    } finally {
      setBusy(false);
    }
  };

  const startEditNote = (note: ContactNote) => {
    setEditingNoteId(note.id);
    setEditingNoteDate(note.noteDate || localDateKey());
    setEditingNoteText(note.noteText);
    setEditingNoteCalledByMe(note.calledByMe);
  };

  const cancelEditNote = () => {
    setEditingNoteId(null);
    setEditingNoteDate(localDateKey());
    setEditingNoteText("");
    setEditingNoteCalledByMe(false);
  };

  const saveEditedNote = async (note: ContactNote) => {
    if (!ctx) return;
    if (!editingNoteText.trim()) {
      setMessage("La nota non può essere vuota.");
      return;
    }

    lockCurrentCandidateListOrder();
    setBusy(true);
    try {
      const { error } = await ctx.client
        .from("recruiting_notes")
        .update({
          note_date: editingNoteDate,
          note_text: editingNoteText.trim(),
          called_by_me: editingNoteCalledByMe,
        })
        .eq("id", note.id)
        .eq("owner_key", ctx.ownerKey);

      if (error) throw error;

      await clearWaitingRoomNew(note.candidateId);
      cancelEditNote();
      await loadAll(ctx);
      setMessage("Nota modificata.");
    } catch (error: any) {
      setMessage(
        "Errore nella modifica della nota: " + (error?.message || error)
      );
    } finally {
      setBusy(false);
    }
  };

  const deleteNote = async (note: ContactNote) => {
    if (!ctx || !await confirmAction("Eliminare questa nota?")) return;
    lockCurrentCandidateListOrder();
    const { error } = await ctx.client.from("recruiting_notes").delete().eq("id", note.id);
    if (error) {
      setMessage("Errore nell'eliminazione della nota: " + error.message);
      return;
    }
    await clearWaitingRoomNew(note.candidateId);
    if (editingNoteId === note.id) cancelEditNote();
    await loadAll(ctx);
  };

  const completeHrSyncNote = async (note: ContactNote) => {
    if (!ctx) return;

    const candidate = allCandidates.find(
      (item) => item.id === note.candidateId
    );
    const candidateName =
      candidate?.fullName || "questo nominativo";

    if (
      !await confirmAction(
        `Confermi che la nota di ${candidateName} è stata sincronizzata su HR Specialist?`
      )
    ) {
      return;
    }

    setBusy(true);
    try {
      const { error } = await ctx.client
        .from("recruiting_notes")
        .update({ hr_sync_pending: false })
        .eq("id", note.id)
        .eq("owner_key", ctx.ownerKey);

      if (error) throw error;

      setNotes((current) =>
        current.map((item) =>
          item.id === note.id
            ? { ...item, hrSyncPending: false }
            : item
        )
      );

      const hasOtherPendingHrNote = notes.some(
        (item) =>
          item.id !== note.id &&
          item.candidateId === note.candidateId &&
          item.hrSyncPending
      );

      // Se questa era l'ultima nota HR in attesa del nominativo, elimina
      // anche un'eventuale vecchia riga stato rimasta in coda: non deve
      // ricomparire dopo aver premuto FATTO sulla nota.
      if (!hasOtherPendingHrNote) {
        const { error: queueError } = await ctx.client
          .from("recruiting_hr_status_sync_queue")
          .delete()
          .eq("owner_key", ctx.ownerKey)
          .eq("candidate_id", note.candidateId);

        if (queueError) throw queueError;

        setHrStatusSyncItems((current) =>
          current.filter(
            (item) => item.candidateId !== note.candidateId
          )
        );
      }

      setMessage(
        "Fatto: la nota è stata rimossa dalle NOTE DA SINCRONIZZARE. Rimane salvata nella scheda del contatto."
      );
    } catch (error: any) {
      setMessage(
        "Errore nel completamento della sincronizzazione nota: " +
          (error?.message || error)
      );
    } finally {
      setBusy(false);
    }
  };

  const completeHrStatusSync = async (item: HrStatusSyncItem) => {
    if (!ctx) return;

    const candidate = allCandidates.find(
      (candidate) => candidate.id === item.candidateId
    );
    const candidateName =
      candidate?.fullName || "questo nominativo";

    if (
      !await confirmAction(
        `Confermi che lo stato di ${candidateName} è stato sincronizzato su HR Specialist?`
      )
    ) {
      return;
    }

    setBusy(true);
    try {
      const { error } = await ctx.client
        .from("recruiting_hr_status_sync_queue")
        .delete()
        .eq("id", item.id)
        .eq("owner_key", ctx.ownerKey);

      if (error) throw error;

      setHrStatusSyncItems((current) =>
        current.filter((queueItem) => queueItem.id !== item.id)
      );
      setMessage(
        "Fatto: lo stato è stato rimosso dagli STATI DA SINCRONIZZARE."
      );
    } catch (error: any) {
      setMessage(
        "Errore nel completamento della sincronizzazione stato: " +
          (error?.message || error)
      );
    } finally {
      setBusy(false);
    }
  };

  const acceptIncomingCandidate = async (
    incoming: HrIncomingCandidate
  ) => {
    if (!ctx) return;

    if (
      !await confirmAction(
        `Accettare ${incoming.fullName} e inserirlo nei CONTATTI con tutte le note importate?`
      )
    ) {
      return;
    }

    setBusy(true);
    try {
      const { data, error } = await ctx.client.rpc(
        "recruiting_accept_incoming_candidate",
        { p_incoming_id: incoming.id }
      );

      if (error) throw error;

      await loadAll(ctx);
      setMessage(
        `${incoming.fullName} accettato: nominativo e ${incoming.notes.length} note importati nei CONTATTI.`
      );

      if (data) {
        selectedCandidateIdRef.current = String(data);
        setSelectedCandidateId(String(data));
      }
    } catch (error: any) {
      setMessage(
        "Errore nell'accettazione del nominativo: " +
          (error?.message || error)
      );
    } finally {
      setBusy(false);
    }
  };

  const rejectIncomingCandidate = async (
    incoming: HrIncomingCandidate
  ) => {
    if (!ctx) return;

    if (
      !await confirmAction(
        `Scartare ${incoming.fullName}? Non verrà inserito nei CONTATTI.`
      )
    ) {
      return;
    }

    setBusy(true);
    try {
      const { error } = await ctx.client
        .from("recruiting_hr_incoming_candidates")
        .update({
          status: "rejected",
          decided_at: new Date().toISOString(),
        })
        .eq("id", incoming.id);

      if (error) throw error;

      await loadAll(ctx);
      setMessage(
        `${incoming.fullName} rimosso dalla coda IN ARRIVO.`
      );
    } catch (error: any) {
      setMessage(
        "Errore nello scarto del nominativo: " +
          (error?.message || error)
      );
    } finally {
      setBusy(false);
    }
  };


  const insertEvent = async ({
    candidateId,
    type,
    customType,
    date,
    time,
    notesText,
    reminderMinutes = 15,
  }: {
    candidateId: string | null;
    type: EventType;
    customType: string;
    date: string;
    time: string;
    notesText: string;
    reminderMinutes?: number;
  }) => {
    if (!ctx) return null;
    if (!date) {
      setMessage("Seleziona la data dell'attività.");
      return null;
    }
    if (type === "ALTRO" && !customType.trim()) {
      setMessage("Scrivi il tipo di attività nella voce ALTRO.");
      return null;
    }

    const { data, error } = await ctx.client
      .from("recruiting_events")
      .insert({
        owner_key: ctx.ownerKey,
        candidate_id: candidateId,
        event_date: date,
        event_time: time || null,
        reminder_minutes: reminderMinutes,
        event_type: type,
        custom_type: type === "ALTRO" ? customType.trim() : "",
        notes: notesText.trim(),
      })
      .select("id")
      .single();

    if (error) throw error;

    const eventId = String(data.id);
    await syncEventToGoogleIfConnected(eventId);
    return eventId;
  };

  const addActivityFromContact = async () => {
    if (!selectedCandidate) return;

    const linkedCandidateId =
      activityCandidateId || selectedCandidate.id;

    if (!linkedCandidateId) {
      setMessage("Seleziona il nominativo da collegare all'attività.");
      return;
    }

    setBusy(true);
    try {
      const eventId = await insertEvent({
        candidateId: linkedCandidateId,
        type: activityType,
        customType: activityCustom,
        date: activityDate,
        time: activityTime,
        notesText: activityNotes,
        reminderMinutes: activityReminderMinutes,
      });
      if (!eventId) return;

      const native = (window as any).AndroidReminders;
      if (native && activityDate && activityTime) {
        const start = new Date(`${activityDate}T${activityTime}:00`).getTime();
        const reminderAt = start - activityReminderMinutes * 60000;
        if (Number.isFinite(reminderAt) && reminderAt > Date.now()) {
          try {
            native.schedule(
              `recruiting:${eventId}`,
              `${EVENT_LABELS[activityType]} · ${selectedCandidate.fullName}`,
              `${activityDate} ore ${activityTime} · Calendario`,
              reminderAt
            );
          } catch (error) { console.warn("Promemoria Android", error); }
        }
      }

      setActivityCandidateId(selectedCandidate.id);
      setActivityType("CHIAMARE");
      setActivityCustom("");
      setActivityDate(localDateKey());
      setActivityTime("");
      setActivityNotes("");
      setActivityReminderMinutes(15);
      await loadAll(ctx || undefined);
      setMessage("Attività aggiunta al calendario.");
    } catch (error: any) {
      setMessage("Errore nell'aggiunta al calendario: " + (error?.message || error));
    } finally {
      setBusy(false);
    }
  };

  const addActivityFromCalendar = async () => {
    setBusy(true);
    try {
      const eventId = await insertEvent({
        candidateId: calendarCandidateId || null,
        type: calendarType,
        customType: calendarCustom,
        date: calendarDate,
        time: calendarTime,
        notesText: calendarNotes,
      });
      if (!eventId) return;

      setCalendarType("CHIAMARE");
      setCalendarCustom("");
      setCalendarDate(localDateKey());
      setCalendarTime("");
      setCalendarNotes("");
      await loadAll(ctx || undefined);
      setMessage("Attività aggiunta al calendario.");
    } catch (error: any) {
      setMessage("Errore nell'aggiunta al calendario: " + (error?.message || error));
    } finally {
      setBusy(false);
    }
  };

  const openGoogleImport = (
    event: GoogleCalendarExternalEvent
  ) => {
    const summaryNeedle = normalizeFilterValue(event.summary);
    const matchedCandidate = allCandidates.find((candidate) => {
      const nameNeedle = normalizeFilterValue(candidate.fullName);
      return (
        nameNeedle.length >= 4 &&
        summaryNeedle.includes(nameNeedle)
      );
    });

    const noteParts = [
      event.description,
      event.location ? `Luogo: ${event.location}` : "",
      `Importato da Google Calendar: ${event.calendar_name}`,
    ].filter(Boolean);

    setGoogleImportEvent(event);
    setGoogleImportCandidateId(matchedCandidate?.id || "");
    setGoogleImportType("ALTRO");
    setGoogleImportCustom(event.summary || "EVENTO GOOGLE");
    setGoogleImportDate(
      event.start_date || event.date_keys?.[0] || localDateKey()
    );
    setGoogleImportTime(event.all_day ? "" : event.start_time || "");
    setGoogleImportNotes(noteParts.join("\n"));
    setGoogleImportNewCandidateOpen(false);
    setGoogleImportNewName("");
    setGoogleImportNewZone("");
    setGoogleImportNewPhone("");
    setGoogleImportNewEmail("");
    setGoogleImportNewReferrer("");
    setGoogleImportNewCandidateMessage("");
  };

  const createGoogleImportExternalCandidate = async () => {
    if (!ctx || !googleImportEvent) return;

    const fullName = googleImportNewName.trim().toLocaleUpperCase("it");
    if (!fullName) {
      setGoogleImportNewCandidateMessage(
        "Inserisci almeno nome e cognome."
      );
      return;
    }

    const existingExternal = allCandidates.find(
      (candidate) =>
        candidate.contactScope === "external" &&
        normalizeCandidateName(candidate.fullName) ===
          normalizeCandidateName(fullName)
    );

    if (existingExternal) {
      setGoogleImportCandidateId(existingExternal.id);
      setGoogleImportNewCandidateOpen(false);
      setGoogleImportNewCandidateMessage(
        "Il nominativo era già presente nei Contatti esterni: l'ho associato all'evento."
      );
      return;
    }

    setBusy(true);
    setGoogleImportNewCandidateMessage("");

    try {
      let geography = {
        provinceCode: "",
        region: "",
        latitude: null as number | null,
        longitude: null as number | null,
      };

      if (googleImportNewZone.trim()) {
        try {
          const geo = await geocodeRecruitingCandidateZone(
            googleImportNewZone.trim()
          );
          geography = {
            provinceCode: geo.provinceCode || "",
            region: geo.region || "",
            latitude:
              geo.latitude !== null && Number.isFinite(geo.latitude)
                ? geo.latitude
                : null,
            longitude:
              geo.longitude !== null && Number.isFinite(geo.longitude)
                ? geo.longitude
                : null,
          };
        } catch (error) {
          console.warn(
            "GOOGLE IMPORT EXTERNAL CONTACT GEOGRAPHY ERROR:",
            error
          );
        }
      }

      const { data, error } = await ctx.client
        .from("recruiting_candidates")
        .insert({
          owner_key: ctx.ownerKey,
          contact_scope: "external",
          full_name: fullName,
          operational_zone:
            googleImportNewZone.trim().toLocaleUpperCase("it"),
          sector_energy: false,
          sector_other: "CONTATTO ESTERNO",
          company_name: "",
          referrer: googleImportNewReferrer.trim(),
          phone: googleImportNewPhone.trim(),
          email: googleImportNewEmail.trim(),
          contact_status: "DA_CHIAMARE",
          forwarded_to: "",
          province_code: geography.provinceCode,
          region: geography.region,
          latitude: geography.latitude,
          longitude: geography.longitude,
        })
        .select("id")
        .single();

      if (error) throw error;

      const newCandidateId = String(data.id);
      setGoogleImportCandidateId(newCandidateId);
      setGoogleImportNewCandidateOpen(false);
      setGoogleImportNewCandidateMessage(
        "Nominativo aggiunto ai Contatti esterni e associato all'evento."
      );
      setGoogleImportNewName("");
      setGoogleImportNewZone("");
      setGoogleImportNewPhone("");
      setGoogleImportNewEmail("");
      setGoogleImportNewReferrer("");

      await loadAll(ctx);
    } catch (error: any) {
      setGoogleImportNewCandidateMessage(
        "Errore nell'aggiunta del nominativo: " +
          (error?.message || error)
      );
    } finally {
      setBusy(false);
    }
  };

  const importGoogleEventToInternal = async () => {
    if (!ctx || !googleImportEvent) return;

    if (!googleImportDate) {
      setMessage("Seleziona la data dell'attività.");
      return;
    }

    if (
      googleImportType === "ALTRO" &&
      !googleImportCustom.trim()
    ) {
      setMessage("Indica il tipo dell'attività.");
      return;
    }

    const sourceKey =
      `${googleImportEvent.calendar_id}|${googleImportEvent.id}`;

    if (importedGoogleEventKeys.has(sourceKey)) {
      setMessage(
        "Questo evento Google è già stato importato nel calendario interno."
      );
      setGoogleImportEvent(null);
      return;
    }

    setBusy(true);
    try {
      const { error } = await ctx.client
        .from("recruiting_events")
        .insert({
          owner_key: ctx.ownerKey,
          candidate_id: googleImportCandidateId || null,
          event_date: googleImportDate,
          event_time: googleImportTime || null,
          event_type: googleImportType,
          custom_type:
            googleImportType === "ALTRO"
              ? googleImportCustom.trim()
              : "",
          notes: googleImportNotes.trim(),
          source_type: "GOOGLE",
          source_external_id: googleImportEvent.id,
          source_external_calendar_id:
            googleImportEvent.calendar_id,
          google_sync_status: "external_import",
        });

      if (error) throw error;

      setGoogleImportEvent(null);
      setCalendarOriginFilters((current) =>
        current.includes("APP")
          ? current
          : [...current, "APP"]
      );
      await loadAll(ctx);
      setMessage(
        googleImportCandidateId
          ? "Evento Google importato nel calendario interno e associato al nominativo."
          : "Evento Google importato nel calendario interno. Potrai associarlo a un nominativo anche in seguito."
      );
    } catch (error: any) {
      setMessage(
        "Errore durante l'importazione dell'evento Google: " +
          (error?.message || error)
      );
    } finally {
      setBusy(false);
    }
  };

  const toggleEventCompleted = async (event: RecruitingEvent) => {
    if (!ctx) return;
    const { error } = await ctx.client
      .from("recruiting_events")
      .update({ completed: !event.completed, updated_at: new Date().toISOString() })
      .eq("id", event.id);
    if (error) {
      setMessage("Errore nell'aggiornamento attività: " + error.message);
      return;
    }

    if (event.sourceType !== "GOOGLE") {
      await syncEventToGoogleIfConnected(event.id);
    }
    await loadAll(ctx);
  };

  const deleteEvent = async (event: RecruitingEvent) => {
    if (!ctx || !await confirmAction("Eliminare questa attività dal calendario?")) return;

    if (
      googleCalendarConnected &&
      event.sourceType !== "GOOGLE"
    ) {
      try {
        await deleteGoogleCalendarEvent(event.id);
      } catch (error: any) {
        setMessage(
          "Non ho eliminato l'attività perché Google Calendar non ha risposto correttamente: " +
            (error?.message || error)
        );
        return;
      }
    }

    const { error } = await ctx.client.from("recruiting_events").delete().eq("id", event.id);
    if (error) {
      setMessage("Errore nell'eliminazione attività: " + error.message);
      return;
    }
    setEventModalId(null);
    await loadAll(ctx);
  };

  const openEventModal = (
    event: RecruitingEvent,
    mode: "view" | "edit" = "view"
  ) => {
    setEventModalId(event.id);
    setEventModalMode(mode);
    setEventEditCandidateId(event.candidateId || "");
    setEventEditType(event.eventType);
    setEventEditCustom(event.customType);
    setEventEditDate(event.eventDate);
    setEventEditTime(formatTime(event.eventTime));
    setEventEditNotes(event.notes);
  };

  const saveEventChanges = async () => {
    if (!ctx || !eventModalId) return;

    if (!eventEditDate) {
      setMessage("Seleziona la data dell'attività.");
      return;
    }

    if (eventEditType === "ALTRO" && !eventEditCustom.trim()) {
      setMessage("Scrivi il tipo di attività.");
      return;
    }

    setBusy(true);
    try {
      const { error } = await ctx.client
        .from("recruiting_events")
        .update({
          candidate_id: eventEditCandidateId || null,
          event_date: eventEditDate,
          event_time: eventEditTime || null,
          event_type: eventEditType,
          custom_type:
            eventEditType === "ALTRO" ? eventEditCustom.trim() : "",
          notes: eventEditNotes.trim(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", eventModalId);

      if (error) throw error;

      const importedFromGoogle =
        eventModalEvent?.sourceType === "GOOGLE";

      if (!importedFromGoogle) {
        await syncEventToGoogleIfConnected(eventModalId);
      }

      await loadAll(ctx);
      setEventModalMode("view");
      setMessage(
        importedFromGoogle
          ? "Attività importata aggiornata nel calendario interno."
          : googleCalendarConnected
          ? "Attività aggiornata e sincronizzata con Google Calendar."
          : "Attività aggiornata."
      );
    } catch (error: any) {
      setMessage(
        "Errore nella modifica dell'attività: " +
          (error?.message || error)
      );
    } finally {
      setBusy(false);
    }
  };

  const openReadOnlyContact = (candidateId: string | null) => {
    if (!candidateId) {
      setMessage("Questa attività non è collegata a un nominativo.");
      return;
    }

    setCalendarContactPreviewId(candidateId);
  };

  const openFullContactDetails = (candidateId: string) => {
    const candidate = allCandidates.find(
      (item) => item.id === candidateId
    );
    const targetScope: RecruitingContactScope =
      candidate?.contactScope === "external"
        ? "external"
        : "internal";

    setCalendarContactPreviewId(null);
    setEventModalId(null);

    try {
      window.localStorage.setItem(
        `recruiting_selected_candidate_${targetScope}`,
        candidateId
      );
    } catch {
      // La selezione viene comunque gestita nello stato corrente.
    }

    if (onOpenContact) {
      onOpenContact(targetScope, candidateId);
      return;
    }

    if (targetScope === "external") {
      setSection("external_contacts");
    } else {
      setSelectedCandidateId(candidateId);
      setSection("contacts");
    }

    window.setTimeout(() => {
      document
        .getElementById(`recruiting-candidate-${candidateId}`)
        ?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
    }, targetScope === "external" ? 220 : 100);
  };

  const candidateName = (candidateId: string | null) =>
    allCandidates.find((candidate) => candidate.id === candidateId)?.fullName ||
    "Senza contatto";

  const recruitingEventOrigin = (
    event: RecruitingEvent
  ): "APP" | "EXTERNAL" => {
    if (!event.candidateId) return "APP";
    const candidate = allCandidates.find(
      (item) => item.id === event.candidateId
    );
    return candidate?.contactScope === "external"
      ? "EXTERNAL"
      : "APP";
  };

  const eventModalEvent =
    events.find((event) => event.id === eventModalId) || null;

  const crmDetailEvent =
    crmCalendarEvents.find(
      (event) => event.id === crmDetailEventId
    ) || null;

  // Apri il dettaglio originale quando gli eventi sono disponibili.
  const openedCalendarRequestRef = useRef<number | null>(null);
  useEffect(() => {
    if (section !== "calendar" || !calendarOpenRequest) return;
    if (openedCalendarRequestRef.current === calendarOpenRequest.requestId) return;
    const sourceKey = calendarOpenRequest.sourceKey;
    const separator = sourceKey.indexOf(":");
    const origin = sourceKey.slice(0, separator);
    const identifier = sourceKey.slice(separator + 1);
    if (calendarOpenRequest.date && /^\d{4}-\d{2}-\d{2}$/.test(calendarOpenRequest.date)) {
      setCalendarMonth(calendarOpenRequest.date.slice(0, 7));
      setCalendarDate(calendarOpenRequest.date);
    }
    if (origin === "hr") {
      const found = events.find(event => event.id === identifier);
      if (!found) return;
      openEventModal(found, "view");
    } else if (origin === "crm") {
      const found = crmCalendarEvents.find(event => event.crmEventId === identifier || event.id === identifier);
      if (!found) return;
      setCrmDetailEventId(found.id);
    } else if (origin === "google") {
      const found = googleExternalEvents.find(event => sourceKey === "google:" + event.calendar_id + ":" + event.id);
      if (!found) return;
      setGoogleDetailEvent(found);
    } else {
      setMessage("Origine evento non riconosciuta.");
    }
    openedCalendarRequestRef.current = calendarOpenRequest.requestId;
  }, [section, calendarOpenRequest, events, crmCalendarEvents, googleExternalEvents]);

  const calendarContactPreview =
    allCandidates.find(
      (candidate) => candidate.id === calendarContactPreviewId
    ) || null;

  const calendarContactPreviewNotes = useMemo(
    () =>
      notes
        .filter(
          (note) => note.candidateId === calendarContactPreviewId
        )
        .sort((a, b) =>
          `${b.noteDate}|${b.createdAt}`.localeCompare(
            `${a.noteDate}|${a.createdAt}`
          )
        ),
    [notes, calendarContactPreviewId]
  );

  const calendarAssociatedCandidates = useMemo(() => {
    const ids = new Set(
      events
        .map((event) => event.candidateId)
        .filter((value): value is string => Boolean(value))
    );

    return alphabeticalAllCandidates.filter((candidate) =>
      ids.has(candidate.id)
    );
  }, [events, alphabeticalAllCandidates]);

  const importedGoogleEventKeys = useMemo(
    () =>
      new Set(
        events
          .filter(
            (event) =>
              event.sourceType === "GOOGLE" &&
              event.sourceExternalId
          )
          .map(
            (event) =>
              `${event.sourceExternalCalendarId}|${event.sourceExternalId}`
          )
      ),
    [events]
  );

  const calendarCells = useMemo(
    () => getMonthCells(calendarMonth),
    [calendarMonth]
  );

  useEffect(() => {
    if (
      section !== "calendar" ||
      !calendarTodayFocusPendingRef.current ||
      calendarMonth !== localMonthKey()
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      const todayCell = document.getElementById(
        "recruiting-calendar-today"
      );

      if (!todayCell) return;

      todayCell.scrollIntoView({
        behavior: "smooth",
        block: "center",
        inline: "center",
      });

      calendarTodayFocusPendingRef.current = false;
    }, 180);

    return () => window.clearTimeout(timer);
  }, [section, calendarMonth, calendarCells]);

  useEffect(() => {
    if (section !== "calendar") return;

    let cancelled = false;

    const pending = crmCalendarEvents
      .map((event) => ({
        event,
        directZone: crmZone(event),
        hint: crmZoneHint(event),
      }))
      .filter(
        (item) =>
          !item.directZone &&
          item.hint &&
          !crmResolvedZones[item.event.crmEventId]
      );

    const uniqueHints = new Map<
      string,
      Array<CrmCalendarEvent>
    >();

    pending.forEach(({ event, hint }) => {
      const key = normalizePlaceName(hint);
      const group = uniqueHints.get(key) || [];
      group.push(event);
      uniqueHints.set(key, group);
    });

    if (!uniqueHints.size) return;

    void (async () => {
      for (const [, groupedEvents] of uniqueHints) {
        if (cancelled) return;

        const hint = crmZoneHint(groupedEvents[0]);
        if (!hint) continue;

        try {
          const geo = await geocodeRecruitingCandidateZone(hint);
          const province = geo.provinceCode || "";
          const city = hint.toLocaleUpperCase("it");
          const label = province ? `${city} · ${province}` : city;

          if (!cancelled) {
            setCrmResolvedZones((current) => {
              const next = { ...current };
              groupedEvents.forEach((event) => {
                next[event.crmEventId] = label;
              });
              return next;
            });
          }
        } catch (error) {
          console.warn("CRM ZONE GEOCODING ERROR:", hint, error);
        }

        await new Promise((resolve) =>
          window.setTimeout(resolve, 350)
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    section,
    crmCalendarEvents,
    crmResolvedZones,
  ]);

  useEffect(() => {
    const googleOriginSelected =
      calendarOriginFilters.includes("GOOGLE");

    if (
      section !== "calendar" ||
      (!showFullGoogleCalendar && !googleOriginSelected) ||
      !googleCalendarConnected
    ) {
      return;
    }

    void loadFullGoogleCalendar(calendarMonth);
  }, [
    section,
    showFullGoogleCalendar,
    calendarOriginFilters,
    googleCalendarConnected,
    calendarMonth,
  ]);

  const resetMapInstance = () => {
    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }
    markersRef.current = null;
    agentMarkersRef.current.clear();
    if (agentHighlightTimerRef.current !== null) {
      window.clearTimeout(agentHighlightTimerRef.current);
      agentHighlightTimerRef.current = null;
    }
    regionsLayerRef.current = null;
    provincesLayerRef.current = null;
  };

  const refreshRecruitingMap = async () => {
    setMapRefreshing(true);
    setMapBoundariesError("");

    try {
      resetMapInstance();
      setRegionsGeoJson(null);
      candidateMapFailedZonesRef.current.clear();
      await loadAll(ctx || undefined);
    } catch (error: any) {
      console.error("REFRESH RECRUITING MAP ERROR:", error);
      setMapBoundariesError(
        "Errore durante l'aggiornamento della mappa: " +
          (error?.message || error)
      );
    } finally {
      setMapRefreshing(false);
    }
  };

  const escapeVCardValue = (value: string) =>
    String(value || "")
      .replace(/\\/g, "\\\\")
      .replace(/\n/g, "\\n")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,");

  const addCandidateToPhoneContacts = async (candidate: Candidate) => {
    const fullName = String(candidate.fullName || "").trim() || "Contatto";
    const phone = String(candidate.phone || "").trim();
    const email = String(candidate.email || "").trim();
    const company = String(candidate.companyName || "").trim();

    const nameParts = fullName.split(/\s+/).filter(Boolean);
    const originalFamilyName =
      nameParts.length > 1 ? nameParts[nameParts.length - 1] : "";
    const givenName =
      nameParts.length > 1
        ? nameParts.slice(0, -1).join(" ")
        : fullName;

    // Se manca la sigla, risali alla provincia dalla città senza inventarla.
    let provinceCode = normalizeProvinceCode(candidate.provinceCode);
    if (!italianProvinceFullName(provinceCode) && candidate.operationalZone.trim()) {
      try {
        const geo = await geocodeRecruitingCandidateZone(
          candidate.operationalZone,
          "",
          candidate.region
        );
        provinceCode = normalizeProvinceCode(geo.provinceCode);
      } catch (error) {
        console.warn("CONTACT PROVINCE LOOKUP ERROR:", error);
      }
    }
    const provinceName = italianProvinceFullName(provinceCode);
    const familyName = [originalFamilyName, provinceName, "HR"]
      .filter(Boolean)
      .join(" ");
    const contactDisplayName = [givenName, familyName]
      .filter(Boolean)
      .join(" ");

    if (window.AndroidContacts?.addContact) {
      window.AndroidContacts.addContact(
        JSON.stringify({
          name: contactDisplayName,
          givenName,
          familyName,
          phone,
          email,
          company,
        })
      );
      setMessage(
        provinceName
          ? "Apro la Rubrica Android con cognome, provincia per esteso e HR."
          : "Apro la Rubrica Android con HR. Provincia non disponibile: controllala prima di salvare."
      );
      return;
    }

    const lines = [
      "BEGIN:VCARD",
      "VERSION:3.0",
      `N:${escapeVCardValue(familyName)};${escapeVCardValue(givenName)};;;`,
      `FN:${escapeVCardValue(contactDisplayName)}`,
    ];

    if (phone) {
      lines.push(`TEL;TYPE=CELL:${escapeVCardValue(phone)}`);
    }

    if (email) {
      lines.push(`EMAIL;TYPE=INTERNET:${escapeVCardValue(email)}`);
    }

    if (company) {
      lines.push(`ORG:${escapeVCardValue(company)}`);
    }

    lines.push("END:VCARD");

    const safeName =
      fullName
        .replace(/[^a-zA-Z0-9À-ÿ _-]/g, "")
        .trim()
        .replace(/\s+/g, "_") || "contatto";

    const file = new File(
      [lines.join("\r\n")],
      `${safeName}.vcf`,
      { type: "text/vcard;charset=utf-8" }
    );

    try {
      const canShare =
        typeof navigator.share === "function" &&
        (typeof navigator.canShare !== "function" ||
          navigator.canShare({ files: [file] }));

      if (canShare) {
        await navigator.share({
          files: [file],
          title: contactDisplayName,
        });

        setMessage(
          "Seleziona Contatti/Rubrica dal pannello Android per salvare il nominativo."
        );
        return;
      }
    } catch (error: any) {
      if (error?.name === "AbortError") return;
      console.warn("VCARD SHARE ERROR:", error);
    }

    const blob = new Blob([lines.join("\r\n")], {
      type: "text/vcard;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `${safeName}.vcf`;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();

    window.setTimeout(() => URL.revokeObjectURL(url), 1500);

    setMessage(
      "Ho preparato il file VCF da aprire con Contatti." +
        (!provinceName ? " Provincia non disponibile: controllala prima di salvare." : "")
    );
  };

  const showCandidateOnMap = async (candidate: Candidate) => {
    const zone =
      candidate.id === selectedCandidateId
        ? editZone.trim() || candidate.operationalZone.trim()
        : candidate.operationalZone.trim();

    if (!zone) {
      setMessage(
        "Per mostrare il nominativo sulla mappa devi prima indicare la zona operativa."
      );
      return;
    }

    setMapCandidateBusyId(candidate.id);
    setMessage("Posiziono il nominativo sulla mappa...");

    try {
      const storedCoordinatesAreValid =
        normalizePlaceName(zone) ===
          normalizePlaceName(candidate.operationalZone) &&
        candidate.latitude !== null &&
        candidate.longitude !== null &&
        Number.isFinite(candidate.latitude) &&
        Number.isFinite(candidate.longitude);

      const geo = storedCoordinatesAreValid
        ? {
            latitude: candidate.latitude,
            longitude: candidate.longitude,
            region: candidate.region,
            provinceCode: candidate.provinceCode,
            displayName: zone,
          }
        : await geocodeRecruitingCandidateZone(
            zone,
            candidate.provinceCode,
            candidate.region
          );

      if (
        geo.latitude === null ||
        geo.longitude === null ||
        !Number.isFinite(geo.latitude) ||
        !Number.isFinite(geo.longitude)
      ) {
        throw new Error(
          "Zona non riconosciuta. Prova a indicare una città o località più precisa."
        );
      }

      const region = normalizeItalianRegion(geo.region || "");

      setFocusedCandidateMap({
        candidateId: candidate.id,
        fullName: candidate.fullName,
        phone: candidate.phone,
        email: candidate.email,
        zone,
        region,
        status: candidate.status,
        latitude: geo.latitude,
        longitude: geo.longitude,
      });

      if (ctx) {
        const { error: coordinateError } = await ctx.client
          .from("recruiting_candidates")
          .update({
            latitude: geo.latitude,
            longitude: geo.longitude,
            province_code:
              geo.provinceCode || candidate.provinceCode || "",
            region: region || candidate.region || "",
            updated_at: new Date().toISOString(),
          })
          .eq("id", candidate.id)
          .eq("owner_key", ctx.ownerKey);

        if (!coordinateError) {
          setCandidates((current) =>
            current.map((item) =>
              item.id === candidate.id
                ? {
                    ...item,
                    latitude: geo.latitude,
                    longitude: geo.longitude,
                    provinceCode:
                      geo.provinceCode ||
                      item.provinceCode,
                    region: region || item.region,
                  }
                : item
            )
          );
        }
      }

      setMapView("candidates");
      setMapShowActiveAgents(true);
      setMapDmFilters([]);
      setMapCandidateStatusFilters((current) =>
        current.length === 0 || current.includes(candidate.status)
          ? current
          : [...current, candidate.status]
      );
      setMapReturnView(null);

      if (ITALIAN_REGIONS.includes(region as any)) {
        setMapRegion(region);
        setMapMode("region");
      } else {
        setMapMode("italy");
      }

      setSection("map");
      setMessage(
        `${candidate.fullName} è evidenziato nella mappa insieme agli AGENTI ATTIVI.`
      );
    } catch (error: any) {
      console.error("SHOW CANDIDATE MAP ERROR:", error);
      setMessage(
        "Non riesco a posizionare il nominativo sulla mappa: " +
          (error?.message || error)
      );
    } finally {
      setMapCandidateBusyId(null);
    }
  };

  const visibleMapRegions = useMemo(() => {
    if (mapMode === "region") return [mapRegion];
    if (mapMode === "macroarea") {
      return macroareas.find((macro) => macro.id === mapMacroareaId)?.regions || [];
    }
    return [] as string[];
  }, [mapMode, mapRegion, mapMacroareaId, macroareas]);

  const mapDmOptions = useMemo(
    () =>
      Array.from(
        new Set(
          activeAgents
            .map((agent) => agent.dmReference.trim())
            .filter(Boolean)
        )
      ).sort((a, b) =>
        a.localeCompare(b, "it", { sensitivity: "base" })
      ),
    [activeAgents]
  );

  const visibleMapAgents = useMemo(() => {
    return activeAgents
      .filter((agent) => {
        if (agent.latitude === null || agent.longitude === null) return false;

        if (
          mapDmFilters.length > 0 &&
          !mapDmFilters.includes(agent.dmReference.trim())
        ) {
          return false;
        }

        if (mapMode === "italy") return true;
        const region = normalizeItalianRegion(agent.region || agent.zone);
        return visibleMapRegions.includes(region);
      })
      .sort((a, b) => {
        const aTime = a.createdAt
          ? new Date(a.createdAt).getTime()
          : Number.MAX_SAFE_INTEGER;
        const bTime = b.createdAt
          ? new Date(b.createdAt).getTime()
          : Number.MAX_SAFE_INTEGER;

        if (aTime !== bTime) return aTime - bTime;
        return a.id.localeCompare(b.id);
      });
  }, [activeAgents, mapMode, visibleMapRegions, mapDmFilters]);

  const focusMapAgent = (agent: ActiveAgent) => {
    if (
      agent.latitude === null ||
      agent.longitude === null ||
      !mapRef.current
    ) {
      return;
    }

    setFocusedMapAgentId(agent.id);

    const map = mapRef.current;
    const marker = agentMarkersRef.current.get(agent.id);
    const focusPosition =
      marker?.getLatLng() ||
      L.latLng(agent.latitude, agent.longitude);
    const targetZoom = Math.max(
      map.getZoom(),
      mapMode === "region" ? 9 : 8
    );

    map.flyTo(focusPosition, targetZoom, {
      animate: true,
      duration: 0.65,
    });

    mapElementRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });

    if (!marker) return;

    window.setTimeout(() => {
      marker.openPopup();

      const markerElement = marker.getElement();
      const badge = markerElement?.querySelector("div") as HTMLElement | null;
      if (!badge) return;

      badge.style.transition =
        "transform .18s ease, box-shadow .18s ease";
      badge.style.transform = "scale(1.28)";
      badge.style.boxShadow =
        "0 0 0 6px rgba(249,115,22,.24), 0 4px 14px rgba(15,23,42,.34)";

      if (agentHighlightTimerRef.current !== null) {
        window.clearTimeout(agentHighlightTimerRef.current);
      }

      agentHighlightTimerRef.current = window.setTimeout(() => {
        badge.style.transform = "";
        badge.style.boxShadow = "0 2px 8px rgba(0,0,0,.28)";
        agentHighlightTimerRef.current = null;
      }, 1800);
    }, 380);
  };

  const mapStatusFilteredCandidates = useMemo(
    () =>
      candidates.filter(
        (candidate) =>
          mapCandidateStatusFilters.length === 0 ||
          mapCandidateStatusFilters.includes(candidate.status)
      ),
    [candidates, mapCandidateStatusFilters]
  );

  const visibleMapCandidates = useMemo(() => {
    return mapStatusFilteredCandidates.filter((candidate) => {
      if (
        candidate.latitude === null ||
        candidate.longitude === null ||
        !Number.isFinite(candidate.latitude) ||
        !Number.isFinite(candidate.longitude)
      ) {
        return false;
      }

      if (mapMode === "italy") return true;
      const region = normalizeItalianRegion(
        candidate.region || candidate.operationalZone
      );
      return visibleMapRegions.includes(region);
    });
  }, [mapStatusFilteredCandidates, mapMode, visibleMapRegions]);

  const mapAgentsToRender =
    mapView === "agents" || mapShowActiveAgents
      ? visibleMapAgents
      : [];

  const geocodeMissingCandidateMapPoints = async () => {
    if (!ctx || candidateMapGeocodingRef.current) return;

    const pending = mapStatusFilteredCandidates.filter(
      (candidate) =>
        candidate.operationalZone.trim() &&
        (candidate.latitude === null ||
          candidate.longitude === null ||
          !Number.isFinite(candidate.latitude) ||
          !Number.isFinite(candidate.longitude))
    );

    const groups = new Map<string, Candidate[]>();
    pending.forEach((candidate) => {
      const key = [
        normalizePlaceName(candidate.operationalZone),
        normalizeProvinceCode(candidate.provinceCode),
        normalizePlaceName(candidate.region),
      ].join("|");
      if (!key || candidateMapFailedZonesRef.current.has(key)) return;
      const current = groups.get(key) || [];
      current.push(candidate);
      groups.set(key, current);
    });

    const entries = Array.from(groups.entries());
    if (!entries.length) return;

    candidateMapGeocodingRef.current = true;
    setMapCandidateGeocoding(true);
    setMapCandidateGeocodingProgress({
      done: 0,
      total: entries.length,
    });

    try {
      for (let index = 0; index < entries.length; index += 1) {
        const [zoneKey, groupedCandidates] = entries[index];
        const zone = groupedCandidates[0]?.operationalZone.trim();
        if (!zone) continue;

        try {
          const referenceCandidate = groupedCandidates[0];
          const geo = await geocodeRecruitingCandidateZone(
            zone,
            referenceCandidate?.provinceCode || "",
            referenceCandidate?.region || ""
          );

          if (
            geo.latitude === null ||
            geo.longitude === null ||
            !Number.isFinite(geo.latitude) ||
            !Number.isFinite(geo.longitude)
          ) {
            throw new Error("Zona non riconosciuta");
          }

          const ids = groupedCandidates.map((candidate) => candidate.id);
          const normalizedRegion = normalizeItalianRegion(
            geo.region || groupedCandidates[0]?.region || ""
          );

          const { error } = await ctx.client
            .from("recruiting_candidates")
            .update({
              latitude: geo.latitude,
              longitude: geo.longitude,
              province_code:
                geo.provinceCode ||
                groupedCandidates[0]?.provinceCode ||
                "",
              region:
                normalizedRegion ||
                groupedCandidates[0]?.region ||
                "",
              updated_at: new Date().toISOString(),
            })
            .eq("owner_key", ctx.ownerKey)
            .in("id", ids);

          if (error) throw error;

          setCandidates((current) =>
            current.map((candidate) =>
              ids.includes(candidate.id)
                ? {
                    ...candidate,
                    latitude: geo.latitude,
                    longitude: geo.longitude,
                    provinceCode:
                      geo.provinceCode ||
                      candidate.provinceCode,
                    region:
                      normalizedRegion ||
                      candidate.region,
                  }
                : candidate
            )
          );
        } catch (error) {
          console.warn(
            "CANDIDATE MAP GEOCODING ERROR:",
            zone,
            error
          );
          candidateMapFailedZonesRef.current.add(zoneKey);
        }

        setMapCandidateGeocodingProgress({
          done: index + 1,
          total: entries.length,
        });

        if (index < entries.length - 1) {
          await new Promise((resolve) =>
            window.setTimeout(resolve, 1100)
          );
        }
      }
    } finally {
      candidateMapGeocodingRef.current = false;
      setMapCandidateGeocoding(false);
    }
  };

  useEffect(() => {
    if (section !== "map" || mapView !== "candidates") return;
    void geocodeMissingCandidateMapPoints();
  }, [
    section,
    mapView,
    mapCandidateStatusFilters,
    mapStatusFilteredCandidates.length,
  ]);

  useEffect(() => {
    if (
      section !== "map" ||
      (regionsGeoJson && provincesGeoJson)
    ) {
      return;
    }

    let cancelled = false;
    setMapBoundariesLoading(true);
    setMapBoundariesError("");

    const loadRegions = regionsGeoJson
      ? Promise.resolve(regionsGeoJson)
      : fetch(ITALY_REGIONS_GEOJSON_URL).then((response) => {
          if (!response.ok) {
            throw new Error("Confini regionali non disponibili");
          }
          return response.json();
        });

    const loadProvinces = provincesGeoJson
      ? Promise.resolve(provincesGeoJson)
      : fetch(ITALY_PROVINCES_GEOJSON_URL).then((response) => {
          if (!response.ok) {
            throw new Error("Confini provinciali non disponibili");
          }
          return response.json();
        });

    Promise.allSettled([loadRegions, loadProvinces])
      .then(([regionResult, provinceResult]) => {
        if (cancelled) return;

        if (regionResult.status === "fulfilled") {
          setRegionsGeoJson(regionResult.value);
        }

        if (provinceResult.status === "fulfilled") {
          setProvincesGeoJson(provinceResult.value);
        }

        const errors: string[] = [];
        if (regionResult.status === "rejected") {
          console.error(
            "ITALY REGIONS MAP ERROR:",
            regionResult.reason
          );
          errors.push("confini regionali");
        }
        if (provinceResult.status === "rejected") {
          console.error(
            "ITALY PROVINCES MAP ERROR:",
            provinceResult.reason
          );
          errors.push("confini provinciali");
        }

        if (errors.length) {
          setMapBoundariesError(
            `Non riesco a caricare: ${errors.join(" e ")}.`
          );
        }
      })
      .finally(() => {
        if (!cancelled) setMapBoundariesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [section, regionsGeoJson, provincesGeoJson]);

  useEffect(() => {
    if (section !== "map") return;
    void loadAll(ctx || undefined);
  }, [section]);

  useEffect(() => {
    if (section !== "map" || !mapElementRef.current || !regionsGeoJson) return;

    if (!mapRef.current) {
      mapRef.current = L.map(mapElementRef.current, {
        center: [42.6, 12.5],
        zoom: 5,
        minZoom: 5,
        maxZoom: 10,
        zoomControl: true,
        attributionControl: false,
        maxBounds: [
          [35.0, 6.0],
          [47.5, 19.0],
        ],
        maxBoundsViscosity: 1,
      });
      mapRef.current.getContainer().style.background = "#dff4fb";
      markersRef.current = L.layerGroup().addTo(mapRef.current);
    }

    const map = mapRef.current;
    const markerLayer = markersRef.current;
    markerLayer?.clearLayers();
    agentMarkersRef.current.clear();

    if (regionsLayerRef.current) {
      regionsLayerRef.current.removeFrom(map);
      regionsLayerRef.current = null;
    }

    if (provincesLayerRef.current) {
      provincesLayerRef.current.removeFrom(map);
      provincesLayerRef.current = null;
    }

    const selectedRegions =
      mapMode === "italy"
        ? [...ITALIAN_REGIONS]
        : visibleMapRegions.map((region) => normalizeItalianRegion(region));

    const filteredFeatures = (regionsGeoJson.features || []).filter((feature: any) => {
      const regionName = normalizeItalianRegion(String(feature?.properties?.reg_name || ""));
      return selectedRegions.includes(regionName as any);
    });

    const selectedGeoJson = {
      ...regionsGeoJson,
      features: filteredFeatures,
    };

    if (provincesGeoJson) {
      const provinceFeatures = (
        provincesGeoJson.features || []
      ).filter((feature: any) => {
        const regionName = normalizeItalianRegion(
          String(feature?.properties?.reg_name || "")
        );
        return selectedRegions.includes(regionName as any);
      });

      const provinceLayer = L.geoJSON(
        {
          ...provincesGeoJson,
          features: provinceFeatures,
        },
        {
          style: (feature: any) => ({
            color: "#ffffff",
            weight: mapMode === "region" ? 2.2 : 1.25,
            opacity: 1,
            fillColor: provinceFillColor(feature),
            fillOpacity: mapMode === "region" ? 0.78 : 0.68,
          }),
          onEachFeature: (feature: any, layer: any) => {
            const provinceName = String(
              feature?.properties?.prov_name || ""
            );
            const provinceCode = String(
              feature?.properties?.prov_acr || ""
            );
            const provinceLabel = provinceCode
              ? `${provinceName} (${provinceCode})`
              : provinceName;

            layer.bindTooltip(provinceLabel, {
              permanent: mapMode === "region",
              direction: "center",
              opacity: mapMode === "region" ? 0.9 : 0.82,
              interactive: false,
              pane: "overlayPane",
              className: "recruiting-map-province-label",
            });

            layer.on("mouseover", () => {
              layer.setStyle({
                fillOpacity: 0.92,
                weight: 2.4,
              });
            });

            layer.on("mouseout", () => {
              layer.setStyle({
                fillOpacity:
                  mapMode === "region" ? 0.78 : 0.68,
                weight: mapMode === "region" ? 2.2 : 1.25,
              });
            });
          },
        }
      ).addTo(map);

      provincesLayerRef.current = provinceLayer;
    }

    const regionLayer = L.geoJSON(selectedGeoJson, {
      style: () => ({
        color: "#475569",
        weight: 2,
        opacity: 1,
        fillColor: "#ffffff",
        fillOpacity: 0,
      }),
      onEachFeature: (feature: any, layer: any) => {
        const regionName = normalizeItalianRegion(
          String(feature?.properties?.reg_name || "")
        );

        layer.bindTooltip(regionName, {
          permanent: true,
          direction: "center",
          opacity: 0.82,
          interactive: false,
          pane: "overlayPane",
          className: "recruiting-map-region-label",
        });

        if (mapMode === "italy" || mapMode === "macroarea") {
          layer.on("click", () => {
            setMapReturnView({
              mode: mapMode,
              macroareaId: mapMacroareaId,
            });
            setMapRegion(regionName);
            setMapMode("region");
          });

          layer.on("mouseover", () => {
            layer.setStyle({
              fillColor: "#ffffff",
              fillOpacity: 0.08,
            });
          });

          layer.on("mouseout", () => {
            layer.setStyle({
              fillColor: "#ffffff",
              fillOpacity: 0,
            });
          });
        }
      },
    }).addTo(map);

    regionsLayerRef.current = regionLayer;

    const cityRegions =
      mapMode === "italy"
        ? [...ITALIAN_REGIONS]
        : selectedRegions;
    ITALY_MAJOR_CITIES
      .filter((city) => {
        const normalizedCityRegion = normalizeItalianRegion(city.region);
        if (!cityRegions.includes(normalizedCityRegion as any)) return false;
        return mapMode === "region" ? true : Boolean(city.primary);
      })
      .forEach((city) => {
        const cityIcon = L.divIcon({
          className: "",
          html: `<div style="white-space:nowrap;font-size:${
            mapMode === "region" ? 11 : 9
          }px;font-weight:${city.primary ? 900 : 700};color:#000000;opacity:.9;text-shadow:0 1px 0 rgba(255,255,255,.8);">• ${escapeHtml(
            city.name
          )}</div>`,
          iconSize: [90, 18],
          iconAnchor: [0, 9],
        });
        L.marker([city.lat, city.lng], {
          icon: cityIcon,
          interactive: false,
          keyboard: false,
          zIndexOffset: -500,
        }).addTo(markerLayer!);
      });

    const agentLocationGroups = new Map<string, ActiveAgent[]>();

    mapAgentsToRender.forEach((agent) => {
      if (agent.latitude === null || agent.longitude === null) return;

      const zoneKey = normalizePlaceName(agent.zone || "");
      const regionKey = normalizeItalianRegion(
        agent.region || agent.zone || ""
      );
      const coordinateKey =
        `${agent.latitude.toFixed(5)}|${agent.longitude.toFixed(5)}`;
      const locationKey = zoneKey
        ? `${regionKey}|${zoneKey}`
        : coordinateKey;

      const group = agentLocationGroups.get(locationKey) || [];
      group.push(agent);
      agentLocationGroups.set(locationKey, group);
    });

    const agentVisualOffsets = new Map<
      string,
      { x: number; y: number }
    >();

    agentLocationGroups.forEach((group) => {
      const sortedGroup = [...group].sort((a, b) =>
        `${a.firstName} ${a.lastName} ${a.id}`.localeCompare(
          `${b.firstName} ${b.lastName} ${b.id}`,
          "it",
          { sensitivity: "base" }
        )
      );

      if (sortedGroup.length === 1) {
        agentVisualOffsets.set(sortedGroup[0].id, {
          x: 0,
          y: 0,
        });
        return;
      }

      sortedGroup.forEach((agent, index) => {
        const ring = Math.floor(index / 8);
        const ringStart = ring * 8;
        const itemsInRing = Math.min(
          8,
          sortedGroup.length - ringStart
        );
        const indexInRing = index - ringStart;

        const minRadiusForSpacing =
          (itemsInRing * 36) / (2 * Math.PI);
        const radiusPx =
          Math.max(22, minRadiusForSpacing) + ring * 38;
        const angle =
          -Math.PI / 2 +
          (Math.PI * 2 * indexInRing) / itemsInRing;

        agentVisualOffsets.set(agent.id, {
          x: Math.round(Math.cos(angle) * radiusPx),
          y: Math.round(Math.sin(angle) * radiusPx),
        });
      });
    });

    mapAgentsToRender.forEach((agent) => {
      if (agent.latitude === null || agent.longitude === null) return;
      const initials = `${agent.firstName.charAt(0)}${agent.lastName.charAt(0)}`.toUpperCase() || "A";
      const visualOffset =
        agentVisualOffsets.get(agent.id) || { x: 0, y: 0 };

      const icon = L.divIcon({
        className: "",
        html: `<div style="width:32px;height:32px;border-radius:999px;background:#f97316;color:white;border:3px solid white;box-shadow:0 2px 8px rgba(0,0,0,.28);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:900;transform:translate(${visualOffset.x}px,${visualOffset.y}px);transform-origin:center;position:relative;z-index:2;pointer-events:auto;">${escapeHtml(initials)}</div>`,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });

      const marker = L.marker(
        [agent.latitude, agent.longitude],
        { icon }
      );
      marker.bindTooltip(
        escapeHtml(`${agent.firstName} ${agent.lastName}`),
        {
          direction: "top",
          offset: [
            visualOffset.x,
            visualOffset.y - 14,
          ],
        }
      );
      const normalizedAgentPhone = String(agent.phone || "").replace(/\D/g, "");
      const normalizedAgentName = normalizePlaceName(
        `${agent.firstName} ${agent.lastName}`
      );
      const linkedCandidate =
        allCandidates.find((candidate) => {
          const candidatePhone = String(candidate.phone || "").replace(/\D/g, "");
          if (
            normalizedAgentPhone &&
            candidatePhone &&
            normalizedAgentPhone === candidatePhone
          ) {
            return true;
          }
          return (
            normalizePlaceName(candidate.fullName) === normalizedAgentName
          );
        }) || null;

      const agentEmail = linkedCandidate?.email || "";
      const popup = document.createElement("div");
      popup.style.minWidth = "220px";

      const title = document.createElement("div");
      title.style.fontWeight = "900";
      title.style.fontSize = "15px";
      title.style.marginBottom = "7px";
      title.textContent = `${agent.firstName} ${agent.lastName}`;
      popup.appendChild(title);

      const details = document.createElement("div");
      details.innerHTML =
        `<div><strong>Cellulare:</strong> ${escapeHtml(agent.phone || "—")}</div>` +
        `<div><strong>Email:</strong> ${escapeHtml(agentEmail || "—")}</div>` +
        `<div><strong>Zona:</strong> ${escapeHtml(agent.zone || "—")}</div>`;
      popup.appendChild(details);

      const actions = document.createElement("div");
      actions.style.display = "flex";
      actions.style.gap = "6px";
      actions.style.flexWrap = "wrap";
      actions.style.marginTop = "10px";

      const popupButtonStyle =
        "display:inline-flex;align-items:center;justify-content:center;padding:7px 9px;border-radius:8px;font-size:11px;font-weight:900;text-decoration:none;cursor:pointer;";

      const sheetButton = document.createElement("button");
      sheetButton.type = "button";
      sheetButton.textContent = "SCHEDA";
      sheetButton.setAttribute(
        "style",
        popupButtonStyle +
          "border:1px solid #93c5fd;background:#dbeafe;color:#1d4ed8;"
      );
      sheetButton.onclick = () => {
        map.closePopup();

        window.dispatchEvent(
          new CustomEvent("open-agent-management-record", {
            detail: {
              recruitingAgentId: agent.id,
              fullName: `${agent.firstName} ${agent.lastName}`
                .trim()
                .toLocaleUpperCase("it"),
              phone: agent.phone || "",
              zone: agent.zone || "",
              region: agent.region || "",
              dm: agent.dmReference || "",
              showOnMap:
                agent.latitude !== null &&
                agent.longitude !== null,
            },
          })
        );
      };
      actions.appendChild(sheetButton);

      if (agent.phone) {
        const phoneLink = document.createElement("a");
        phoneLink.href = phoneHref(agent.phone);
        phoneLink.textContent = "☎ TEL";
        phoneLink.setAttribute(
          "style",
          popupButtonStyle +
            "border:1px solid #86efac;background:#dcfce7;color:#166534;"
        );
        actions.appendChild(phoneLink);
      }

      if (agentEmail) {
        const emailLink = document.createElement("a");
        emailLink.href = emailHref(agentEmail);
        emailLink.textContent = "✉ MAIL";
        emailLink.setAttribute(
          "style",
          popupButtonStyle +
            "border:1px solid #93c5fd;background:#eff6ff;color:#1d4ed8;"
        );
        actions.appendChild(emailLink);
      } else {
        const emailDisabled = document.createElement("span");
        emailDisabled.textContent = "✉ MAIL";
        emailDisabled.setAttribute(
          "style",
          popupButtonStyle +
            "border:1px solid #e2e8f0;background:#f8fafc;color:#94a3b8;cursor:not-allowed;"
        );
        emailDisabled.title = "Email non disponibile nella scheda collegata";
        actions.appendChild(emailDisabled);
      }

      popup.appendChild(actions);
      marker.bindPopup(popup, {
        offset: [
          visualOffset.x,
          visualOffset.y - 14,
        ],
      });
      marker.addTo(markerLayer!);
      agentMarkersRef.current.set(agent.id, marker);
    });

    if (mapView === "candidates") {
      visibleMapCandidates.forEach((candidate, index) => {
        if (
          candidate.id === focusedCandidateMap?.candidateId ||
          candidate.latitude === null ||
          candidate.longitude === null
        ) {
          return;
        }

        const statusStyle = getStatusDefinition(candidate.status);
        const nameParts = candidate.fullName
          .split(/\s+/)
          .filter(Boolean);
        const initials =
          nameParts
            .slice(0, 2)
            .map((part) => part.charAt(0))
            .join("")
            .toUpperCase() || "N";

        const hash = candidate.id
          .split("")
          .reduce(
            (acc, char) =>
              ((acc << 5) - acc + char.charCodeAt(0)) | 0,
            0
          );
        const angle = ((Math.abs(hash) % 360) * Math.PI) / 180;
        const radius = ((Math.abs(hash) % 4) + 1) * 0.0018;
        const markerLat =
          candidate.latitude + Math.sin(angle) * radius;
        const markerLng =
          candidate.longitude + Math.cos(angle) * radius;

        const candidateIcon = L.divIcon({
          className: "",
          html: `<div style="width:34px;height:34px;border-radius:999px;background:${statusStyle.background};color:${statusStyle.color};border:4px solid ${statusStyle.border};box-shadow:0 2px 8px rgba(0,0,0,.22);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:900;">${escapeHtml(initials)}</div>`,
          iconSize: [34, 34],
          iconAnchor: [17, 17],
        });

        const marker = L.marker([markerLat, markerLng], {
          icon: candidateIcon,
        });

        marker.bindTooltip(escapeHtml(candidate.fullName), {
          direction: "top",
          offset: [0, -15],
        });

        const candidatePopup = document.createElement("div");
        candidatePopup.style.minWidth = "230px";

        const candidateHeader = document.createElement("div");
        candidateHeader.style.fontSize = "11px";
        candidateHeader.style.fontWeight = "900";
        candidateHeader.style.color = statusStyle.color;
        candidateHeader.style.marginBottom = "4px";
        candidateHeader.textContent = "NOMINATIVO IN LAVORAZIONE";
        candidatePopup.appendChild(candidateHeader);

        const candidateTitle = document.createElement("div");
        candidateTitle.style.fontWeight = "900";
        candidateTitle.style.fontSize = "15px";
        candidateTitle.style.marginBottom = "7px";
        candidateTitle.textContent = candidate.fullName;
        candidatePopup.appendChild(candidateTitle);

        const candidateDetails = document.createElement("div");
        candidateDetails.innerHTML =
          `<div><strong>Stato:</strong> ${escapeHtml(statusStyle.label)}</div>` +
          `<div><strong>Cellulare:</strong> ${escapeHtml(candidate.phone || "—")}</div>` +
          `<div><strong>Email:</strong> ${escapeHtml(candidate.email || "—")}</div>` +
          `<div><strong>Zona:</strong> ${escapeHtml(candidate.operationalZone || "—")}</div>`;
        candidatePopup.appendChild(candidateDetails);

        const candidateActions = document.createElement("div");
        candidateActions.style.display = "flex";
        candidateActions.style.gap = "6px";
        candidateActions.style.flexWrap = "wrap";
        candidateActions.style.marginTop = "10px";

        const candidateActionStyle =
          "display:inline-flex;align-items:center;justify-content:center;padding:7px 9px;border-radius:8px;font-size:11px;font-weight:900;text-decoration:none;cursor:pointer;";

        const candidateSheetButton = document.createElement("button");
        candidateSheetButton.type = "button";
        candidateSheetButton.textContent = "SCHEDA";
        candidateSheetButton.setAttribute(
          "style",
          candidateActionStyle +
            "border:1px solid #93c5fd;background:#dbeafe;color:#1d4ed8;"
        );
        candidateSheetButton.onclick = () => {
          map.closePopup();
          openFullContactDetails(candidate.id);
        };
        candidateActions.appendChild(candidateSheetButton);

        if (candidate.phone) {
          const candidatePhoneLink = document.createElement("a");
          candidatePhoneLink.href = phoneHref(candidate.phone);
          candidatePhoneLink.textContent = "☎ TEL";
          candidatePhoneLink.setAttribute(
            "style",
            candidateActionStyle +
              "border:1px solid #86efac;background:#dcfce7;color:#166534;"
          );
          candidateActions.appendChild(candidatePhoneLink);
        }

        if (candidate.email) {
          const candidateEmailLink = document.createElement("a");
          candidateEmailLink.href = emailHref(candidate.email);
          candidateEmailLink.textContent = "✉ MAIL";
          candidateEmailLink.setAttribute(
            "style",
            candidateActionStyle +
              "border:1px solid #93c5fd;background:#eff6ff;color:#1d4ed8;"
          );
          candidateActions.appendChild(candidateEmailLink);
        }

        candidatePopup.appendChild(candidateActions);
        marker.bindPopup(candidatePopup);

        marker.addTo(markerLayer!);
      });
    }

    const focusedRegion = focusedCandidateMap
      ? normalizeItalianRegion(focusedCandidateMap.region || focusedCandidateMap.zone)
      : "";

    const focusedCandidateVisible =
      Boolean(focusedCandidateMap) &&
      (mapMode === "italy" || selectedRegions.includes(focusedRegion as any));

    if (focusedCandidateMap && focusedCandidateVisible) {
      const candidateIcon = L.divIcon({
        className: "",
        html: `<div style="width:38px;height:38px;border-radius:999px;background:#2563eb;color:white;border:4px solid white;box-shadow:0 3px 10px rgba(37,99,235,.42);display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:900;">★</div>`,
        iconSize: [38, 38],
        iconAnchor: [19, 19],
      });

      const candidateMarker = L.marker(
        [focusedCandidateMap.latitude, focusedCandidateMap.longitude],
        { icon: candidateIcon }
      );

      candidateMarker.bindTooltip(
        escapeHtml(`CONTATTO: ${focusedCandidateMap.fullName}`),
        {
          permanent: true,
          direction: "top",
          offset: [0, -18],
          opacity: 0.95,
        }
      );

      const focusedPopup = document.createElement("div");
      focusedPopup.style.minWidth = "230px";

      const focusedHeader = document.createElement("div");
      focusedHeader.style.fontSize = "11px";
      focusedHeader.style.fontWeight = "900";
      focusedHeader.style.color = "#2563eb";
      focusedHeader.style.marginBottom = "4px";
      focusedHeader.textContent = "CONTATTO RECRUITING";
      focusedPopup.appendChild(focusedHeader);

      const focusedTitle = document.createElement("div");
      focusedTitle.style.fontWeight = "900";
      focusedTitle.style.fontSize = "15px";
      focusedTitle.style.marginBottom = "7px";
      focusedTitle.textContent = focusedCandidateMap.fullName;
      focusedPopup.appendChild(focusedTitle);

      const focusedDetails = document.createElement("div");
      focusedDetails.innerHTML =
        `<div><strong>Stato:</strong> ${escapeHtml(getStatusDefinition(focusedCandidateMap.status).label)}</div>` +
        `<div><strong>Cellulare:</strong> ${escapeHtml(focusedCandidateMap.phone || "—")}</div>` +
        `<div><strong>Email:</strong> ${escapeHtml(focusedCandidateMap.email || "—")}</div>` +
        `<div><strong>Zona:</strong> ${escapeHtml(focusedCandidateMap.zone || "—")}</div>`;
      focusedPopup.appendChild(focusedDetails);

      const focusedActions = document.createElement("div");
      focusedActions.style.display = "flex";
      focusedActions.style.gap = "6px";
      focusedActions.style.flexWrap = "wrap";
      focusedActions.style.marginTop = "10px";

      const focusedActionStyle =
        "display:inline-flex;align-items:center;justify-content:center;padding:7px 9px;border-radius:8px;font-size:11px;font-weight:900;text-decoration:none;cursor:pointer;";

      const focusedSheetButton = document.createElement("button");
      focusedSheetButton.type = "button";
      focusedSheetButton.textContent = "SCHEDA";
      focusedSheetButton.setAttribute(
        "style",
        focusedActionStyle +
          "border:1px solid #93c5fd;background:#dbeafe;color:#1d4ed8;"
      );
      focusedSheetButton.onclick = () => {
        map.closePopup();
        openFullContactDetails(focusedCandidateMap.candidateId);
      };
      focusedActions.appendChild(focusedSheetButton);

      if (focusedCandidateMap.phone) {
        const focusedPhoneLink = document.createElement("a");
        focusedPhoneLink.href = phoneHref(focusedCandidateMap.phone);
        focusedPhoneLink.textContent = "☎ TEL";
        focusedPhoneLink.setAttribute(
          "style",
          focusedActionStyle +
            "border:1px solid #86efac;background:#dcfce7;color:#166534;"
        );
        focusedActions.appendChild(focusedPhoneLink);
      }

      if (focusedCandidateMap.email) {
        const focusedEmailLink = document.createElement("a");
        focusedEmailLink.href = emailHref(focusedCandidateMap.email);
        focusedEmailLink.textContent = "✉ MAIL";
        focusedEmailLink.setAttribute(
          "style",
          focusedActionStyle +
            "border:1px solid #93c5fd;background:#eff6ff;color:#1d4ed8;"
        );
        focusedActions.appendChild(focusedEmailLink);
      }

      focusedPopup.appendChild(focusedActions);
      candidateMarker.bindPopup(focusedPopup);

      candidateMarker.addTo(markerLayer!);
    }

    const markerCoords: Array<[number, number]> = mapAgentsToRender
      .filter((agent) => agent.latitude !== null && agent.longitude !== null)
      .map((agent) => [agent.latitude as number, agent.longitude as number]);

    if (mapView === "candidates") {
      visibleMapCandidates.forEach((candidate) => {
        if (
          candidate.latitude !== null &&
          candidate.longitude !== null
        ) {
          markerCoords.push([
            candidate.latitude,
            candidate.longitude,
          ]);
        }
      });
    }

    if (focusedCandidateMap && focusedCandidateVisible) {
      markerCoords.push([
        focusedCandidateMap.latitude,
        focusedCandidateMap.longitude,
      ]);
    }

    if (
      markerCoords.length &&
      (mapView === "candidates" ||
        (focusedCandidateMap && focusedCandidateVisible))
    ) {
      if (markerCoords.length === 1) {
        map.setView(markerCoords[0], 9);
      } else {
        map.fitBounds(L.latLngBounds(markerCoords), {
          padding: [65, 65],
          maxZoom: 9,
        });
      }
    } else if (filteredFeatures.length && regionLayer.getBounds().isValid()) {
      map.fitBounds(regionLayer.getBounds(), {
        padding: mapMode === "region" ? [45, 45] : [30, 30],
        maxZoom: mapMode === "region" ? 7 : 6,
      });
    } else {
      map.setView([42.6, 12.5], 5);
    }

    window.setTimeout(() => map.invalidateSize(), 50);
  }, [
    section,
    mapMode,
    mapRegion,
    mapMacroareaId,
    mapView,
    mapShowActiveAgents,
    mapAgentsToRender,
    visibleMapCandidates,
    visibleMapRegions,
    focusedCandidateMap,
    regionsGeoJson,
    provincesGeoJson,
    allCandidates,
  ]);

  useEffect(() => {
    return () => {
      resetMapInstance();
    };
  }, []);

  const changeCalendarMonth = (delta: number) => {
    const [year, month] = calendarMonth.split("-").map(Number);
    const d = new Date(year, month - 1 + delta, 1);
    setCalendarMonth(localMonthKey(d));
  };

  const focusCalendarToday = () => {
    const currentMonth = localMonthKey();
    calendarTodayFocusPendingRef.current = true;

    if (calendarMonth !== currentMonth) {
      setCalendarMonth(currentMonth);
      return;
    }

    window.setTimeout(() => {
      document
        .getElementById("recruiting-calendar-today")
        ?.scrollIntoView({
          behavior: "smooth",
          block: "center",
          inline: "center",
        });
      calendarTodayFocusPendingRef.current = false;
    }, 40);
  };

  useEffect(() => {
    const handleCalendarFocusToday = () => focusCalendarToday();

    window.addEventListener(
      "ge:calendar-focus-today",
      handleCalendarFocusToday
    );

    return () => {
      window.removeEventListener(
        "ge:calendar-focus-today",
        handleCalendarFocusToday
      );
    };
  }, [calendarMonth]);

  if (loading) return <div style={cardStyle}>Caricamento RECRUITING...</div>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, width: "100%", minWidth: 0 }}>
      <style>{`
        .leaflet-tooltip.recruiting-map-province-label,
        .leaflet-tooltip.recruiting-map-region-label {
          background: rgba(255, 255, 255, 0.48);
          border-color: rgba(100, 116, 139, 0.16);
          box-shadow: none;
          color: #000000;
          font-weight: 700;
          pointer-events: none;
        }

        .leaflet-tooltip.recruiting-map-province-label::before,
        .leaflet-tooltip.recruiting-map-region-label::before {
          opacity: 0.18;
        }

        .recruiting-nav-bar {
          display: flex !important;
          flex-direction: column;
          align-items: stretch !important;
          gap: 9px !important;
          width: 100%;
          min-width: 0;
        }
        .recruiting-nav-group {
          display: grid !important;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 8px !important;
          width: 100%;
          min-width: 0;
          margin-left: 0 !important;
        }
        .recruiting-nav-group:last-child {
          grid-template-columns: repeat(2, minmax(0, 1fr));
          padding-top: 9px;
          border-top: 1px solid #cbd5e1;
        }
        .recruiting-nav-button {
          width: 100% !important;
          min-width: 0 !important;
          min-height: 48px !important;
          padding: 9px 5px !important;
          font-size: 14px !important;
          line-height: 1.15 !important;
          white-space: normal !important;
          overflow-wrap: anywhere;
          display: flex !important;
          align-items: center;
          justify-content: center;
          text-align: center;
          gap: 3px;
        }
        .recruiting-contact-layout {
          display: grid;
          grid-template-columns: minmax(290px, 38%) minmax(0, 1fr);
          gap: 14px;
          align-items: start;
          min-width: 0;
        }

        .recruiting-contact-list-card {
          min-height: 0;
        }

        @media (min-width: 821px) {
          .recruiting-contact-layout {
            align-items: stretch;
          }
          .recruiting-contact-list-card {
            display: flex;
            flex-direction: column;
            min-height: 900px;
            height: 100%;
            box-sizing: border-box;
          }
          .recruiting-contact-list-card > .recruiting-contact-list-header {
            flex: 0 0 auto;
          }
          .recruiting-contact-list-card > .recruiting-contact-list-scroll {
            flex: 1 1 0;
            min-height: 0;
            max-height: none;
          }
        }

        .recruiting-contact-list-header {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          align-items: start;
          gap: 10px;
          margin-bottom: 8px;
          min-width: 0;
        }

        .recruiting-contact-list-controls {
          display: grid;
          gap: 10px;
          width: 100%;
          min-width: 0;
        }

        .recruiting-contact-list-controls label > span,
        .recruiting-contact-list-controls > div > span { font-size: 11px; }

        .recruiting-contact-list-controls details,
        .recruiting-contact-list-controls summary {
          min-width: 0;
          max-width: 100%;
        }

        .recruiting-contact-list-scroll {
          max-height: 900px;
          overflow: auto;
          display: grid;
          align-content: start;
          gap: 7px;
        }

        .recruiting-contact-filter-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit,minmax(160px,1fr));
          gap: 10px;
          margin-top: 14px;
        }

        .recruiting-extra-filters-toggle {
          display: none;
        }

        .recruiting-extra-filters {
          display: contents;
        }

        .recruiting-candidate-card {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          gap: 3px;
          align-items: center;
          min-width: 0;
        }

        .recruiting-status-column {
          width: 100%;
          max-width: 100%;
          align-self: center;
          align-items: center;
          display: flex;
          flex-direction: column;
          justify-content: center;
          min-width: 0;
        }

        .recruiting-status-menu {
          width: min(100%, 260px);
          position: relative;
        }

        .recruiting-status-menu > summary {
          list-style: none;
        }

        .recruiting-status-menu > summary::-webkit-details-marker {
          display: none;
        }

        .recruiting-status-options {
          display: grid;
          gap: 5px;
          margin-top: 6px;
          padding: 7px;
          border-radius: 10px;
          border: 1px solid #cbd5e1;
          background: white;
          box-shadow: 0 8px 22px rgba(15, 23, 42, .12);
        }

        .recruiting-status-option {
          width: 100%;
          border-radius: 8px;
          padding: 8px 9px;
          text-align: left;
          font-size: 11px;
          font-weight: 900;
          cursor: pointer;
        }

        .recruiting-contact-detail {
          container-type: inline-size;
          container-name: recruiting-contact-detail;
          min-width: 0;
        }

        .recruiting-detail-bottom-layout {
          display: grid;
          grid-template-columns: minmax(0, 1.25fr) minmax(280px, .75fr);
          gap: 14px;
          align-items: start;
          min-width: 0;
        }

        @container recruiting-contact-detail (max-width: 820px) {
          .recruiting-detail-bottom-layout {
            grid-template-columns: minmax(0, 1fr);
          }
        }

        @media (max-width: 820px) {
          .recruiting-contact-list-header {
            grid-template-columns: minmax(0, 1fr);
          }

          .recruiting-contact-list-controls {
            width: 100%;
          }

          .recruiting-contact-filter-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .recruiting-extra-filters-toggle {
            grid-column: 1 / -1;
            display: flex;
            align-items: center;
            justify-content: space-between;
            width: 100%;
            min-height: 42px;
            padding: 9px 11px;
            border: 1px solid #cbd5e1;
            border-radius: 9px;
            background: #f8fafc;
            color: #334155;
            font-size: 12px;
            font-weight: 900;
            cursor: pointer;
          }

          .recruiting-extra-filters {
            display: none;
            grid-column: 1 / -1;
          }

          .recruiting-extra-filters.is-open {
            display: grid;
            grid-template-columns: minmax(0, 1fr);
            gap: 10px;
          }

          .recruiting-contact-layout,
          .recruiting-detail-bottom-layout {
            grid-template-columns: minmax(0, 1fr);
          }

          .recruiting-contact-list-scroll {
            max-height: 900px;
          }

          .recruiting-candidate-card {
            grid-template-columns: minmax(0, 1fr);
            gap: 3px;
          }

          .recruiting-status-column {
            width: 100%;
          }

          .recruiting-status-column select {
            min-height: 42px;
          }

          .recruiting-nav-group { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; }
          .recruiting-nav-group:last-child { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
          .recruiting-nav-button { min-height: 44px !important; font-size: 10px !important; padding: 8px 4px !important; white-space: normal !important; }

          .recruiting-nav-label-desktop {
            display: none !important;
          }

          .recruiting-nav-label-mobile {
            display: inline !important;
          }

          .recruiting-nav-count {
            margin-left: 3px !important;
            min-width: 15px !important;
            height: 15px !important;
            padding: 0 3px !important;
            font-size: 8px !important;
            flex: 0 0 auto !important;
          }

          .recruiting-nav-waiting-label {
            display: inline-flex !important;
            flex-direction: column !important;
            align-items: center !important;
            justify-content: center !important;
            line-height: .92 !important;
            gap: 0 !important;
          }
        }

        /* Restyling compatto coerente con le sottoschede di Produzione. */
        @media (max-width: 620px) {
          .recruiting-nav-bar {
            display: grid !important;
            grid-template-columns: repeat(2,minmax(0,1fr)) !important;
            gap: 9px !important;
            align-items: stretch !important;
          }
          .recruiting-nav-group {display: contents !important;}
          .recruiting-nav-button {
            width: 100% !important;
            min-width: 0 !important;
            min-height: 58px !important;
            padding: 10px 8px !important;
            border-radius: 13px !important;
            font-size: 12px !important;
            font-weight: 850 !important;
            line-height: 1.2 !important;
            white-space: normal !important;
            text-align: center !important;
            box-shadow: 0 3px 10px rgba(15,23,42,.06);
          }
          .recruiting-nav-label-desktop {display: inline !important;}
          .recruiting-nav-label-mobile {display: none !important;}
        }
        .recruiting-nav-label-mobile {
          display: none;
        }

        .recruiting-modal-backdrop {
          position: fixed;
          inset: 0;
          z-index: 5000;
          background: rgba(15, 23, 42, .55);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 18px;
        }

        .recruiting-modal {
          width: min(760px, 100%);
          max-height: 88vh;
          overflow: auto;
          background: white;
          border-radius: 16px;
          border: 1px solid #cbd5e1;
          box-shadow: 0 20px 70px rgba(15, 23, 42, .35);
          padding: 18px;
        }
      `}</style>
      {!contactsOnly && !hideNavigation && (
        <>
      <div style={cardStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <div>
            <h2 style={{ margin: 0 }}>RECRUITING</h2>
            <div style={{ marginTop: 4, color: "#64748b", fontSize: 13 }}>
              Gestione contatti, note, richiami, appuntamenti e copertura territoriale.
            </div>
          </div>
          <button type="button" onClick={() => {setCallbackOpen(true); void loadAll(ctx || undefined).catch(e=>setCallbackError(String(e?.message || e)));}} style={{...buttonStyle,background:"#ea580c",color:"white"}}>☎ DA RICHIAMARE ({callbackList.length})</button>
          <button
            type="button"
            onClick={() => void loadAll(ctx || undefined)}
            style={{ ...buttonStyle, background: "#e2e8f0" }}
          >
            Aggiorna dati
          </button>
        </div>
      </div>

      <div
        className="recruiting-nav-bar"
        style={{
          display: "flex",
          gap: 8,
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        <div
          className="recruiting-nav-group"
          style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
        >
          {[
            ["contacts", "CONTATTI", "CONTATTI"],
            ["external_contacts", "CONTATTI ESTERNI", "ESTERNI"],
            ["all_contacts", "CONTATTI GENERALE", "TUTTI"],
            ["calendar", "CALENDARIO", "CALENDARIO"],
            ["todos", "☑ COSE DA FARE", "☑ DA FARE"],
            ["map", "MAPPA", "MAPPA"],
          ].map(([key, label, mobileLabel]) => (
            <button
              key={key}
              type="button"
              className="recruiting-nav-button"
              onClick={() => {
                if (key === "calendar") {
                  setGooglePanelOpen(false);
                  setNewActivityPanelOpen(false);
                  calendarTodayFocusPendingRef.current = true;
                  setCalendarMonth(localMonthKey());
                  setCalendarOriginFilters([
                    "APP",
                    "CRM",
                    "EXTERNAL",
                    "GOOGLE",
                  ]);
                  setCalendarCandidateFilter("");
                  setCalendarTypeFilter("");
                  setShowFullGoogleCalendar(true);
                }
                setSection(key as RecruitingSection);
              }}
              style={{
                ...buttonStyle,
                background: section === key ? "#0f172a" : "white",
                color: section === key ? "white" : "#0f172a",
                border: section === key ? "1px solid #0f172a" : "1px solid #cbd5e1",
              }}
            >
              <span className="recruiting-nav-label-desktop">
                {label}
              </span>
              <span className="recruiting-nav-label-mobile">
                {mobileLabel}
              </span>
            </button>
          ))}
        </div>

        <div
          className="recruiting-nav-group"
          style={{
            marginLeft: "auto",
            display: "flex",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <button
            type="button"
            className="recruiting-nav-button"
            onClick={() => setSection("hr_notes")}
            style={{
              ...buttonStyle,
              background:
                section === "hr_notes" ? "#2563eb" : "white",
              color:
                section === "hr_notes" ? "white" : "#1d4ed8",
              border: "1px solid #93c5fd",
            }}
          >
            <span className="recruiting-nav-label-desktop">
              SALA D'ATTESA HR
            </span>
            <span className="recruiting-nav-label-mobile recruiting-nav-waiting-label">
              <span>SALA</span>
              <span>D'ATTESA</span>
            </span>
            {hrSyncPendingCount > 0 && (
              <span
                className="recruiting-nav-count"
                style={{
                  marginLeft: 7,
                  display: "inline-flex",
                  minWidth: 20,
                  height: 20,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 999,
                  padding: "0 5px",
                  background:
                    section === "hr_notes" ? "white" : "#2563eb",
                  color:
                    section === "hr_notes" ? "#2563eb" : "white",
                  fontSize: 11,
                  fontWeight: 900,
                }}
              >
                {hrSyncPendingCount}
              </span>
            )}
          </button>

          <button type="button" className="recruiting-nav-button" title="Nuove note HR" onClick={() => { setSection("hr_notes"); window.setTimeout(() => document.getElementById("hr-new-notes-alerts")?.scrollIntoView({behavior:"smooth",block:"start"}), 150); }}
            style={{...buttonStyle,display:"inline-flex",alignItems:"center",gap:7,border:"1px solid #16a34a",borderRadius:12,background:visibleExistingHrAlerts.length ? "#16a34a" : "#fff",color:visibleExistingHrAlerts.length ? "#fff" : "#475569",fontWeight:800}}>
            <span aria-hidden="true" style={{fontSize:19}}>✉</span>
            <span style={{minWidth:18,textAlign:"center"}}>{visibleExistingHrAlerts.length}</span>
          </button>

          <button
            type="button"
            className="recruiting-nav-button"
            onClick={() => setSection("management")}
            style={{
              ...buttonStyle,
              background:
                section === "management" ? "#0f172a" : "white",
              color:
                section === "management" ? "white" : "#0f172a",
              border:
                section === "management"
                  ? "1px solid #0f172a"
                  : "1px solid #cbd5e1",
            }}
          >
            <span className="recruiting-nav-label-desktop">
              GESTIONE AGENTI ATTIVI / ZONE
            </span>
            <span className="recruiting-nav-label-mobile">
              AGENTI/ZONE
            </span>
          </button>

        </div>
      </div>

        </>
      )}

      {message && (
        <div
          style={{
            ...cardStyle,
            padding: "10px 12px",
            background: "#eff6ff",
            borderColor: "#bfdbfe",
            color: "#1e3a8a",
            fontWeight: 700,
          }}
        >
          {message}
        </div>
      )}

      {section === "external_contacts" && !contactsOnly && (
        <Recruiting
          initialSection="contacts"
          contactScope="external"
          contactsOnly
        />
      )}

      {(section === "contacts" || section === "all_contacts" || contactsOnly) && (
        <>
          <div style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <div>
                <h3 style={{ margin: 0 }}>
                  {contactScope === "external"
                    ? "Database contatti esterni"
                    : section === "all_contacts" ? "Database contatti generale" : "Database contatti"}
                </h3>
                <div style={{ color: "#64748b", fontSize: 13, marginTop: 4 }}>
                  {(section === "all_contacts" && !contactsOnly ? allCandidates : candidates).length} nominativi presenti
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDuplicateCandidates([]);
                  setShowNewContact((value) => !value);
                }}
                style={{ ...buttonStyle, background: "#16a34a", color: "white" }}
              >
                + NUOVO CONTATTO
              </button>
            </div>

            {showNewContact && (
              <div
                style={{
                  marginTop: 14,
                  padding: 14,
                  border: "1px solid #bbf7d0",
                  borderRadius: 10,
                  background: "#f0fdf4",
                }}
              >
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 10 }}>
                  <div>
                    <label style={labelStyle}>Nome e cognome</label>
                    <input
                      value={newName}
                      onChange={(e) => {
                        setNewName(e.target.value.toLocaleUpperCase("it"));
                        if (duplicateCandidates.length) {
                          setDuplicateCandidates([]);
                        }
                      }}
                      style={{
                        ...inputStyle,
                        textTransform: "uppercase",
                      }}
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>Zona operativa</label>
                    <input
                      value={newZone}
                      onChange={(e) =>
                        setNewZone(e.target.value.toLocaleUpperCase("it"))
                      }
                      style={{
                        ...inputStyle,
                        textTransform: "uppercase",
                      }}
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>Settore energia</label>
                    <select
                      value={newSectorEnergy ? "SI" : "NO"}
                      onChange={(e) => {
                        const isEnergy = e.target.value === "SI";
                        setNewSectorEnergy(isEnergy);
                        if (isEnergy) {
                          setNewSectorChoice("");
                          setNewSectorOther("");
                        } else {
                          setNewCompanyChoice("");
                          setNewCompanyName("");
                        }
                      }}
                      style={inputStyle}
                    >
                      <option value="SI">SI</option>
                      <option value="NO">NO</option>
                    </select>
                  </div>

                  {newSectorEnergy ? (
                    <div>
                      <label style={labelStyle}>Azienda</label>
                      <input
                        list="recruiting-company-options"
                        value={newCompanyName || newCompanyChoice}
                        onChange={(e) => {
                          setNewCompanyName(e.target.value);
                          setNewCompanyChoice("");
                        }}
                        placeholder="Scrivi o seleziona un'azienda"
                        style={inputStyle}
                      />
                      <datalist id="recruiting-company-options">
                        {existingCompanies.map((company) => (
                          <option key={company} value={company} />
                        ))}
                      </datalist>
                      <div
                        style={{
                          marginTop: 4,
                          color: "#64748b",
                          fontSize: 11,
                        }}
                      >
                        Puoi scegliere un'azienda esistente oppure scriverne una nuova.
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label style={labelStyle}>Settore attuale</label>
                      <select
                        value={newSectorChoice}
                        onChange={(e) => {
                          setNewSectorChoice(e.target.value);
                          setNewSectorOther("");
                        }}
                        style={inputStyle}
                      >
                        <option value="">SELEZIONA SETTORE...</option>
                        {existingOtherSectors.map((sector) => (
                          <option key={sector} value={sector}>
                            {sector}
                          </option>
                        ))}
                        <option value="__ALTRO__">
                          ALTRO / NUOVO SETTORE
                        </option>
                      </select>

                      {newSectorChoice === "__ALTRO__" && (
                        <input
                          value={newSectorOther}
                          onChange={(e) =>
                            setNewSectorOther(e.target.value)
                          }
                          placeholder="Scrivi il nuovo settore"
                          autoFocus
                          style={{
                            ...inputStyle,
                            marginTop: 8,
                          }}
                        />
                      )}

                      <div
                        style={{
                          marginTop: 4,
                          color: "#64748b",
                          fontSize: 11,
                        }}
                      >
                        Scegli un settore dall'elenco oppure usa ALTRO / NUOVO SETTORE.
                      </div>
                    </div>
                  )}
                  {contactScope === "external" && (
                    <div>
                      <label style={labelStyle}>Segnalatore</label>
                      <input
                        list="recruiting-referrer-options"
                        value={newReferrer}
                        onChange={(e) => setNewReferrer(e.target.value)}
                        placeholder="Scrivi o seleziona un segnalatore"
                        style={inputStyle}
                      />
                      <datalist id="recruiting-referrer-options">
                        {existingReferrers.map((referrer) => (
                          <option key={referrer} value={referrer} />
                        ))}
                      </datalist>
                      <div
                        style={{
                          marginTop: 4,
                          color: "#64748b",
                          fontSize: 11,
                        }}
                      >
                        Puoi scegliere un segnalatore già usato oppure scriverne uno nuovo.
                      </div>
                    </div>
                  )}

                  <div>
                    <label style={labelStyle}>Numero di telefono</label>
                    <input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} style={inputStyle} />
                  </div>
                  <div>
                    <label style={labelStyle}>Email</label>
                    <input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} style={inputStyle} />
                  </div>
                </div>

                {duplicateCandidates.length > 0 && (
                  <div
                    style={{
                      marginTop: 14,
                      padding: 14,
                      border: "3px solid #f59e0b",
                      borderRadius: 12,
                      background: "#fffbeb",
                      boxShadow: "0 4px 14px rgba(146,64,14,.12)",
                    }}
                  >
                    <div
                      style={{
                        color: "#92400e",
                        fontWeight: 900,
                        fontSize: 15,
                      }}
                    >
                      ⚠ NOMINATIVO GIÀ PRESENTE
                    </div>
                    <div
                      style={{
                        marginTop: 5,
                        color: "#78350f",
                        fontSize: 13,
                        fontWeight: 700,
                      }}
                    >
                      Nel database esiste già un contatto con lo stesso nome.
                      Controlla i dati prima di procedere.
                    </div>

                    <div
                      style={{
                        display: "grid",
                        gap: 9,
                        marginTop: 12,
                      }}
                    >
                      {duplicateCandidates.map((candidate) => (
                        <div
                          key={candidate.id}
                          style={{
                            padding: 11,
                            borderRadius: 10,
                            border: "1px solid #fcd34d",
                            background: "#ffffff",
                          }}
                        >
                          <div
                            style={{
                              display: "grid",
                              gridTemplateColumns:
                                "repeat(auto-fit,minmax(170px,1fr))",
                              gap: 9,
                            }}
                          >
                            <div>
                              <div style={labelStyle}>Nome</div>
                              <strong>
                                {candidate.fullName || "—"}
                              </strong>
                            </div>
                            <div>
                              <div style={labelStyle}>Cellulare</div>
                              <strong>
                                {candidate.phone || "—"}
                              </strong>
                            </div>
                            <div>
                              <div style={labelStyle}>Zona</div>
                              <strong>
                                {candidate.operationalZone || "—"}
                              </strong>
                            </div>
                            <div>
                              <div style={labelStyle}>Email</div>
                              <strong
                                style={{
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {candidate.email || "—"}
                              </strong>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div
                      style={{
                        marginTop: 12,
                        fontWeight: 900,
                        color: "#78350f",
                      }}
                    >
                      Vuoi procedere comunque con il nuovo salvataggio?
                    </div>

                    <div
                      style={{
                        display: "flex",
                        gap: 8,
                        marginTop: 10,
                        flexWrap: "wrap",
                      }}
                    >
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void createCandidate(true)}
                        style={{
                          ...buttonStyle,
                          background: "#dc2626",
                          color: "white",
                          opacity: busy ? 0.6 : 1,
                        }}
                      >
                        SÌ, PROCEDI COMUNQUE
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setDuplicateCandidates([])}
                        style={{
                          ...buttonStyle,
                          background: "#e2e8f0",
                          color: "#0f172a",
                        }}
                      >
                        NO, NON SALVARE
                      </button>
                    </div>
                  </div>
                )}

                <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void createCandidate()}
                    style={{ ...buttonStyle, background: "#16a34a", color: "white", opacity: busy ? 0.6 : 1 }}
                  >
                    Salva contatto
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDuplicateCandidates([]);
                      setShowNewContact(false);
                    }}
                    style={{ ...buttonStyle, background: "#e2e8f0" }}
                  >
                    Annulla
                  </button>
                </div>
              </div>
            )}

            <div className="recruiting-contact-filter-grid">
              <div>
                <label style={labelStyle}>CERCA OVUNQUE</label>
                <input type="search" value={everywhereFilter}
                  onChange={e => setEverywhereFilter(e.target.value)}
                  placeholder="Cerca in tutti i campi e in tutte le note..."
                  style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Nome</label>
                <input
                  type="search"
                  value={nameFilter}
                  onChange={(e) => setNameFilter(e.target.value)}
                  placeholder="Cerca nome..."
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={labelStyle}>Zona</label>
                <input
                  type="search"
                  list="recruiting-zone-options"
                  value={zoneFilter}
                  onChange={(e) => setZoneFilter(e.target.value)}
                  placeholder="Cerca zona..."
                  style={inputStyle}
                />
                <datalist id="recruiting-zone-options">
                  {existingZones.map((zone) => (
                    <option key={zone} value={zone} />
                  ))}
                </datalist>
              </div>

              <button
                type="button"
                className="recruiting-extra-filters-toggle"
                onClick={() =>
                  setMobileExtraFiltersOpen((current) => !current)
                }
                aria-expanded={mobileExtraFiltersOpen}
              >
                <span>Altri filtri</span>
                <span aria-hidden="true">
                  {mobileExtraFiltersOpen ? "▲" : "▼"}
                </span>
              </button>

              <div
                className={`recruiting-extra-filters${
                  mobileExtraFiltersOpen ? " is-open" : ""
                }`}
              >
              <div>
                <label style={labelStyle}>Telefono</label>
                <input
                  type="search"
                  inputMode="tel"
                  value={phoneFilter}
                  onChange={(e) => setPhoneFilter(e.target.value)}
                  placeholder="Cerca numero..."
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={labelStyle}>Regione · MULTISELEZIONE</label>
                <div
                  ref={regionFilterMenuRef}
                  style={{
                    position: "relative",
                    width: "100%",
                    minWidth: 0,
                  }}
                >
                  <button
                    type="button"
                    aria-expanded={regionFilterMenuOpen}
                    onClick={() =>
                      setRegionFilterMenuOpen((current) => !current)
                    }
                    style={{
                      ...inputStyle,
                      width: "100%",
                      minHeight: 42,
                      padding: "10px 12px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      background: "white",
                      color: "#0f172a",
                      fontWeight: 800,
                      textTransform: "uppercase",
                      cursor: "pointer",
                      textAlign: "left",
                    }}
                  >
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {regionFilters.length === 0
                        ? "TUTTE LE REGIONI"
                        : regionFilters.length === 1
                        ? regionFilters[0]
                        : `${regionFilters.length} REGIONI SELEZIONATE`}
                    </span>
                    <span aria-hidden="true">
                      {regionFilterMenuOpen ? "▲" : "▼"}
                    </span>
                  </button>

                  {regionFilterMenuOpen && (
                    <div
                      style={{
                        position: "absolute",
                        zIndex: 200,
                        top: "calc(100% + 4px)",
                        left: 0,
                        width: "100%",
                        minWidth: 260,
                        boxSizing: "border-box",
                        display: "grid",
                        gap: 6,
                        padding: 9,
                        border: "1px solid #cbd5e1",
                        borderRadius: 10,
                        background: "#fff",
                        boxShadow: "0 10px 28px rgba(15,23,42,.18)",
                        maxHeight: 300,
                        overflowY: "auto",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setRegionFilters([])}
                        style={{
                          ...buttonStyle,
                          minHeight: 34,
                          padding: "6px 9px",
                          background:
                            regionFilters.length === 0
                              ? "#dbeafe"
                              : "#f8fafc",
                          color: "#1e3a8a",
                          border: "1px solid #bfdbfe",
                          textAlign: "left",
                        }}
                      >
                        TUTTE LE REGIONI
                      </button>

                      {ITALIAN_REGIONS.map((region) => {
                        const checked = regionFilters.includes(region);

                        return (
                          <label
                            key={region}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              padding: "7px 9px",
                              borderRadius: 8,
                              background: checked
                                ? "#eff6ff"
                                : "#fff",
                              border: checked
                                ? "1px solid #93c5fd"
                                : "1px solid #e2e8f0",
                              fontWeight: 800,
                              cursor: "pointer",
                              textTransform: "uppercase",
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(event) =>
                                setRegionFilters((current) =>
                                  event.target.checked
                                    ? [...current, region]
                                    : current.filter(
                                        (item) => item !== region
                                      )
                                )
                              }
                            />
                            {region}
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {contactScope === "external" && (
                <div>
                  <label style={labelStyle}>Segnalatore</label>
                  <select
                    value={referrerFilter}
                    onChange={(e) =>
                      setReferrerFilter(e.target.value)
                    }
                    style={inputStyle}
                  >
                    <option value="">Tutti i segnalatori</option>
                    {existingReferrers.map((referrer) => (
                      <option key={referrer} value={referrer}>
                        {referrer}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label style={labelStyle}>Settore energia</label>
                <select
                  value={sectorFilter}
                  onChange={(e) => {
                    const value = e.target.value as "" | "SI" | "NO";
                    setSectorFilter(value);
                    if (value !== "NO") setSectorOtherFilter("");
                    if (value !== "SI") setCompanyFilter("");
                  }}
                  style={inputStyle}
                >
                  <option value="">Tutti</option>
                  <option value="SI">SI</option>
                  <option value="NO">NO</option>
                </select>
              </div>

              {sectorFilter === "NO" && (
                <div>
                  <label style={labelStyle}>Settore</label>
                  <select
                    value={sectorOtherFilter}
                    onChange={(e) => setSectorOtherFilter(e.target.value)}
                    style={inputStyle}
                  >
                    <option value="">Tutti i settori</option>
                    {existingOtherSectors.map((sector) => (
                      <option key={sector} value={sector}>
                        {sector}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <label style={{ ...labelStyle, marginBottom: 5 }}>Stato</label>
                  <button
                    type="button"
                    onClick={() => setShowStatusManager((value) => !value)}
                    style={{
                      border: 0,
                      background: "transparent",
                      color: "#2563eb",
                      fontSize: 11,
                      fontWeight: 900,
                      cursor: "pointer",
                    }}
                  >
                    MODIFICA
                  </button>
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    const value = e.target.value as "" | CandidateStatus;
                    setStatusFilter(value);
                    if (value) {
                      setExcludedStatusFilters((current) =>
                        current.filter((status) => status !== value)
                      );
                    }
                    if (value !== "INOLTRATO_A") {
                      setForwardedToFilter("");
                    }
                  }}
                  style={inputStyle}
                >
                  <option value="">Tutti gli stati</option>
                  {statusDefinitions.map((option) => (
                    <option
                      key={option.code}
                      value={option.code}
                      style={{
                        background: option.background,
                        color: option.color,
                        fontWeight: 800,
                      }}
                    >
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label style={labelStyle}>Chiamato da me</label>
                <select
                  value={calledByMeFilter}
                  onChange={(e) =>
                    setCalledByMeFilter(
                      e.target.value as "" | "SI" | "NO"
                    )
                  }
                  style={inputStyle}
                >
                  <option value="">Tutti</option>
                  <option value="SI">SI</option>
                  <option value="NO">NO</option>
                </select>
              </div>

              {sectorFilter === "SI" && (
                <div>
                  <label style={labelStyle}>Azienda</label>
                  <select
                    value={companyFilter}
                    onChange={(e) => setCompanyFilter(e.target.value)}
                    style={inputStyle}
                  >
                    <option value="">Tutte le aziende</option>
                    {existingCompanies.map((company) => (
                      <option key={company} value={company}>
                        {company}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {statusFilter === "INOLTRATO_A" && (
                <div>
                  <label style={labelStyle}>Inoltrato a</label>
                  <select
                    value={forwardedToFilter}
                    onChange={(e) => setForwardedToFilter(e.target.value)}
                    style={inputStyle}
                  >
                    <option value="">Tutti</option>
                    {existingForwardedRecipients.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div
                style={{
                  display: "flex",
                  alignItems: "end",
                }}
              >
                <button
                  type="button"
                  onClick={resetContactFilters}
                  disabled={!hasActiveContactFilters}
                  style={{
                    ...buttonStyle,
                    width: "100%",
                    minHeight: 40,
                    background: hasActiveContactFilters
                      ? "#fee2e2"
                      : "#f1f5f9",
                    color: hasActiveContactFilters
                      ? "#b91c1c"
                      : "#94a3b8",
                    border: hasActiveContactFilters
                      ? "1px solid #fecaca"
                      : "1px solid #e2e8f0",
                    opacity: hasActiveContactFilters ? 1 : 0.7,
                    cursor: hasActiveContactFilters
                      ? "pointer"
                      : "default",
                  }}
                >
                  AZZERA FILTRI
                </button>
              </div>
              </div>
            </div>
          </div>

          {showStatusManager && (
            <div
              style={{
                ...cardStyle,
                borderColor: "#c7d2fe",
                background: "#f8faff",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <h3 style={{ margin: 0 }}>Gestione stati</h3>
                  <div
                    style={{
                      marginTop: 4,
                      color: "#64748b",
                      fontSize: 12,
                    }}
                  >
                    Puoi modificare nome e colore, eliminare uno stato oppure
                    crearne uno nuovo. Sono disponibili {STATUS_COLOR_PALETTE.length} colori.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    cancelEditStatus();
                    setShowStatusManager(false);
                  }}
                  style={{ ...buttonStyle, background: "#e2e8f0" }}
                >
                  Chiudi
                </button>
              </div>

              <div style={{ display: "grid", gap: 9, marginTop: 14 }}>
                {statusDefinitions.map((status) => {
                  const isEditing = editingStatusCode === status.code;

                  return (
                    <div
                      key={status.code}
                      style={{
                        padding: 11,
                        borderRadius: 10,
                        border: `3px solid ${status.border}`,
                        background: status.background,
                      }}
                    >
                      {isEditing ? (
                        <div style={{ display: "grid", gap: 10 }}>
                          <div>
                            <label style={labelStyle}>Nome stato</label>
                            <input
                              value={editingStatusLabel}
                              onChange={(e) =>
                                setEditingStatusLabel(
                                  e.target.value.toLocaleUpperCase("it")
                                )
                              }
                              style={inputStyle}
                            />
                          </div>

                          <div>
                            <label style={labelStyle}>Colore</label>
                            <StatusColorPicker
                              value={editingStatusColorKey}
                              onChange={setEditingStatusColorKey}
                            />
                          </div>

                          <div
                            style={{
                              display: "flex",
                              gap: 8,
                              flexWrap: "wrap",
                            }}
                          >
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void saveEditedStatus(status)}
                              style={{
                                ...buttonStyle,
                                background: "#2563eb",
                                color: "white",
                                opacity: busy ? 0.6 : 1,
                              }}
                            >
                              SALVA
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={cancelEditStatus}
                              style={{
                                ...buttonStyle,
                                background: "#e2e8f0",
                              }}
                            >
                              ANNULLA
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "minmax(160px,1fr) auto",
                            gap: 10,
                            alignItems: "center",
                          }}
                        >
                          <div>
                            <strong style={{ color: status.color }}>
                              {status.label}
                            </strong>
                            <div
                              style={{
                                marginTop: 4,
                                color: status.color,
                                fontSize: 11,
                                fontWeight: 800,
                              }}
                            >
                              {statusPaletteByKey(status.colorKey).name}
                            </div>
                          </div>

                          <div
                            style={{
                              display: "flex",
                              gap: 7,
                              flexWrap: "wrap",
                              justifyContent: "flex-end",
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => startEditStatus(status)}
                              style={{
                                ...buttonStyle,
                                background: "#dbeafe",
                                color: "#1d4ed8",
                              }}
                            >
                              MODIFICA
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void deleteStatusDefinition(status)
                              }
                              style={{
                                ...buttonStyle,
                                background: "#fee2e2",
                                color: "#b91c1c",
                                opacity: busy ? 0.6 : 1,
                              }}
                            >
                              ELIMINA
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div
                style={{
                  marginTop: 16,
                  paddingTop: 14,
                  borderTop: "1px solid #c7d2fe",
                  display: "grid",
                  gap: 10,
                }}
              >
                <div>
                  <label style={labelStyle}>Nuovo stato</label>
                  <input
                    value={newStatusLabel}
                    onChange={(e) =>
                      setNewStatusLabel(
                        e.target.value.toLocaleUpperCase("it")
                      )
                    }
                    placeholder="Es. DA RICHIAMARE"
                    style={inputStyle}
                  />
                </div>

                <div>
                  <label style={labelStyle}>Colore</label>
                  <StatusColorPicker
                    value={newStatusColorKey}
                    onChange={setNewStatusColorKey}
                  />
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void addCustomStatus()}
                  style={{
                    ...buttonStyle,
                    width: "fit-content",
                    background: "#2563eb",
                    color: "white",
                    opacity: busy ? 0.6 : 1,
                  }}
                >
                  + AGGIUNGI STATO
                </button>
              </div>
            </div>
          )}

      {reportManagerOpen && (
        <div style={{position:"fixed",inset:0,zIndex:160000,background:"rgba(15,23,42,.7)",display:"grid",placeItems:"center",padding:12}}>
          <div style={{background:"white",borderRadius:14,width:"min(760px,100%)",maxHeight:"85vh",overflowY:"auto",padding:20}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12}}>
              <h2 style={{margin:0}}>Gestione report HR</h2>
              <button type="button" onClick={()=>setReportManagerOpen(false)}>✕ Chiudi</button>
            </div>
            <p style={{fontSize:13,color:"#64748b"}}>Eliminando un report vengono rimossi i suoi flag dai contatti. I nominativi presenti anche in altri report restano segnalati. Il file Excel già scaricato non viene eliminato.</p>
            {!exportReports.length && <p>Nessun report registrato su Supabase.</p>}
            {exportReports.map(r=><div key={r.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,padding:"12px 0",borderBottom:"1px solid #e2e8f0"}}>
              <div><strong>{new Date(r.createdAt).toLocaleString("it-IT")}</strong><div style={{fontSize:13,color:"#64748b"}}>{r.candidateIds.length} nominativi</div></div>
              <button type="button" onClick={()=>deleteExportReport(r.id)} style={{color:"#b91c1c",border:"1px solid #fecaca",borderRadius:8,padding:"9px 12px",background:"#fff7f7"}}>Elimina report</button>
            </div>)}
          </div>
        </div>
      )}
      {exportOpen && (
        <div style={{position:"fixed",inset:0,zIndex:150000,background:"rgba(15,23,42,.65)",display:"grid",placeItems:"center",padding:12}}>
          <div style={{background:"white",borderRadius:16,width:"min(1150px,100%)",maxHeight:"94vh",display:"flex",flexDirection:"column",padding:18,gap:12}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12}}>
              <h2 style={{margin:0}}>Export nominativi HR</h2>
              <button type="button" onClick={()=>setReportManagerOpen(true)} style={{marginLeft:"auto",padding:"9px 12px",borderRadius:8,border:"1px solid #cbd5e1",fontWeight:700}}>GESTIONE REPORT</button>
              <button type="button" onClick={()=>setExportOpen(false)}>✕ Chiudi</button>
            </div>
            <div style={{fontSize:13,color:"#475569"}}>I filtri attivi nella lista nominativi sono applicati anche qui. Seleziona i nominativi e le singole note da esportare.</div>
            <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
              <input value={exportSearch} onChange={e=>setExportSearch(e.target.value)} placeholder="Ricerca nome, stato, zona, email, DM..." style={{flex:"1 1 260px",padding:10,border:"1px solid #cbd5e1",borderRadius:8}} />
              <label style={{display:"flex",alignItems:"center",gap:6,fontSize:13,fontWeight:700,color:"#334155"}}>
                Ordina per
                <select value={exportSortMode} onChange={e=>setExportSortMode(e.target.value as "modified" | "inserted" | "chronological")} style={{padding:10,border:"1px solid #cbd5e1",borderRadius:8,background:"#fff",maxWidth:"100%"}}>
                  <option value="modified">Ultima modifica / nota (più recente)</option>
                  <option value="inserted">Inserimento (più recente)</option>
                  <option value="chronological">Cronologico (più vecchio)</option>
                </select>
              </label>
              <button type="button" onClick={()=>setExportSelected(prev=>new Set([...prev,...exportCandidates.map(c=>c.id)]))}>Seleziona filtrati</button>
              <button type="button" onClick={()=>setExportSelected(prev=>{const next=new Set(prev);exportCandidates.forEach(c=>next.delete(c.id));return next;})}>Deseleziona filtrati</button>
            </div>
            <div style={{overflowY:"auto",flex:1,minHeight:120,border:"1px solid #e2e8f0",borderRadius:10}}>
              {exportCandidates.map(c=>{
                const cn=exportNotesByCandidate.get(c.id)||[];
                const chosen=exportSelected.has(c.id);
                const expanded=exportExpanded.has(c.id);
                return <div key={c.id} style={{borderBottom:"1px solid #e2e8f0",padding:12,background:chosen?"#f0fdf4":"white"}}>
                  <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
                    <input type="checkbox" checked={chosen} onChange={()=>toggleExportCandidate(c.id)} aria-label={`Esporta ${c.fullName}`}/>
                    <strong>{c.fullName}</strong>
                    <span style={{fontSize:12,color:"#64748b"}}>{c.createdAt?.slice(0,10)} · {c.region} · {c.operationalZone} · {c.status}</span>
                    {!!exportHistory[c.id]?.length && <span style={{color:"#b45309",fontSize:12,fontWeight:700}}>Già esportato: {exportHistory[c.id].join(", ")}</span>}
                    {chosen && cn.length>0 && <button type="button" onClick={()=>setExportExpanded(prev=>{const next=new Set(prev);if(next.has(c.id))next.delete(c.id);else next.add(c.id);return next;})}>{expanded?"Nascondi note":`Scegli note (${cn.length})`}</button>}
                  </div>
                  {chosen && expanded && <div style={{padding:"10px 0 0 28px",display:"grid",gap:8}}>
                    <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
                      <button type="button" onClick={()=>setExportNotesSelected(prev=>new Set([...prev,...cn.map(n=>n.id)]))}>Seleziona tutte le note</button>
                      <button type="button" onClick={()=>setExportNotesSelected(prev=>{const next=new Set(prev);cn.forEach(n=>next.delete(n.id));return next;})}>Deseleziona note</button>
                    </div>
                    {cn.map(n=><label key={n.id} style={{display:"flex",alignItems:"start",gap:8,fontSize:13}}>
                      <input type="checkbox" checked={exportNotesSelected.has(n.id)} onChange={()=>setExportNotesSelected(prev=>{const next=new Set(prev);if(next.has(n.id))next.delete(n.id);else next.add(n.id);return next;})}/>
                      <span><span style={{color:"#64748b"}}>{n.noteDate}: </span>{n.noteText}</span>
                    </label>)}
                  </div>}
                </div>;
              })}
            </div>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap"}}>
              <strong>{exportSelected.size} nominativi selezionati</strong>
              <button type="button" onClick={generateRecruitingExcel} disabled={!exportSelected.size} style={{background:"#15803d",color:"white",border:0,borderRadius:9,padding:"12px 20px",fontWeight:800,opacity:exportSelected.size?1:.5}}>GENERA EXCEL</button>
            </div>
          </div>
        </div>
      )}
          <div className="recruiting-contact-layout">
            <div
              className="recruiting-contact-list-card"
              style={cardStyle}
            >
              <div className="recruiting-contact-list-header">
                <div
                  style={{
                    display: "grid",
                    gap: 7,
                    justifyItems: "start",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 7,
                      minWidth: 0,
                      flexWrap: "wrap",
                    }}
                  >
                    <button type="button" onClick={() => {void refreshExportReports();setExportOpen(true);}}
                      style={{background:"#15803d",color:"#fff",border:0,borderRadius:9,padding:"9px 14px",fontWeight:800,cursor:"pointer",whiteSpace:"nowrap"}}>
                      📊 EXPORT
                    </button>
                  <div style={{display:"flex",alignItems:"center",gap:6,marginLeft:"auto",flexShrink:0,flexWrap:"wrap"}}>
                  <button
                    type="button"
                    title={
                      favoriteFilter === "SI"
                        ? "Mostra tutti i nominativi"
                        : "Mostra solo i preferiti"
                    }
                    aria-label={
                      favoriteFilter === "SI"
                        ? "Mostra tutti i nominativi"
                        : "Mostra solo i preferiti"
                    }
                    aria-pressed={favoriteFilter === "SI"}
                    onClick={() =>
                      setFavoriteFilter((current) =>
                        current === "SI" ? "" : "SI"
                      )
                    }
                    style={{
                      width: 36,
                      height: 36,
                      padding: 0,
                      borderRadius: 999,
                      border:
                        favoriteFilter === "SI"
                          ? "2px solid #f59e0b"
                          : "1px solid #cbd5e1",
                      background:
                        favoriteFilter === "SI"
                          ? "#fef3c7"
                          : "#ffffff",
                      color:
                        favoriteFilter === "SI"
                          ? "#d97706"
                          : "#94a3b8",
                      fontSize: 22,
                      lineHeight: 1,
                      cursor: "pointer",
                      display: "grid",
                      placeItems: "center",
                      boxShadow:
                        favoriteFilter === "SI"
                          ? "0 0 0 3px rgba(245,158,11,.12)"
                          : "0 2px 7px rgba(15,23,42,.06)",
                    }}
                  >
                    {favoriteFilter === "SI" ? "★" : "☆"}
                  </button>
                  <button type="button"
                    title={highlightFilter==="SI"?"Mostra tutti i nominativi":"Mostra solo i contatti con fulmine"}
                    aria-label={highlightFilter==="SI"?"Mostra tutti i nominativi":"Mostra solo i contatti evidenziati"}
                    aria-pressed={highlightFilter==="SI"}
                    onClick={()=>setHighlightFilter(current=>current==="SI"?"":"SI")}
                    style={{width:36,height:36,padding:0,borderRadius:999,border:highlightFilter==="SI"?"2px solid #7c3aed":"1px solid #cbd5e1",background:highlightFilter==="SI"?"#ede9fe":"#fff",color:highlightFilter==="SI"?"#7c3aed":"#94a3b8",fontSize:22,cursor:"pointer",display:"grid",placeItems:"center"}}>
                    ⚡
                  </button>
                  {(["missed","happy","sad"] as const).map(kind=>{const active=badgeFilters.includes(kind);const label=kind==="missed"?"Non risposto":kind==="happy"?"Faccina verde":"Faccina rossa";const color=kind==="happy"?"#16a34a":"#dc2626";return <button key={kind} type="button" title={label} aria-label={label} aria-pressed={active} onClick={()=>setBadgeFilters(prev=>prev.includes(kind)?prev.filter(v=>v!==kind):[...prev,kind])} style={{width:36,height:36,padding:0,borderRadius:999,border:active?"2px solid #0f172a":"1px solid #cbd5e1",background:active&&kind!=="missed"?color:"#fff",color:active&&kind!=="missed"?"#fff":color,boxShadow:active?"0 0 0 2px #94a3b8":"none",display:"grid",placeItems:"center",cursor:"pointer"}}><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">{kind==="missed"?<><path d="M3 7c5-5 13-5 18 0l-3 4-4-2V6h-4v3l-4 2z"/><path d="m9 14 6 6m0-6-6 6"/></>:<><circle cx="12" cy="12" r="9.5"/><circle cx="8.5" cy="9" r=".8" fill="currentColor"/><circle cx="15.5" cy="9" r=".8" fill="currentColor"/><path d={kind==="happy"?"M7.5 13.5 Q12 20 16.5 13.5":"M7.5 17 Q12 10.5 16.5 17"}/></>}</svg></button>;})}
                  <details style={{position:"relative",flexShrink:0}}>
                    <summary style={{cursor:"pointer",listStyle:"none",border:"1px solid #cbd5e1",borderRadius:8,padding:"7px 8px",fontSize:11,fontWeight:800,background:regionFilters.length?"#dbeafe":"#fff",color:"#1e3a8a"}}>REGIONE{regionFilters.length? " ("+regionFilters.length+")":""} ▾</summary>
                    <div style={{position:"absolute",top:"100%",right:0,zIndex:250,width:210,maxHeight:300,overflowY:"auto",background:"#fff",border:"1px solid #cbd5e1",borderRadius:8,padding:8,boxShadow:"0 8px 20px #0002"}}>
                      <button type="button" onClick={()=>setRegionFilters([])} style={{...buttonStyle,width:"100%",fontSize:11}}>TUTTE LE REGIONI</button>
                      {ITALIAN_REGIONS.map(region=><label key={region} style={{display:"flex",alignItems:"center",gap:6,padding:"5px 2px",fontSize:12}}><input type="checkbox" checked={regionFilters.includes(region)} onChange={e=>setRegionFilters(prev=>e.target.checked?[...prev,region]:prev.filter(v=>v!==region))}/>{region}</label>)}
                    </div>
                  </details>
                  <select aria-label="Filtro settore energia" value={sectorFilter} onChange={e=>{const value=e.target.value as ""|"SI"|"NO";setSectorFilter(value);if(value!=="NO")setSectorOtherFilter("");if(value!=="SI")setCompanyFilter("");}} style={{border:"1px solid #cbd5e1",borderRadius:8,padding:"7px 4px",fontSize:11,fontWeight:800,background:sectorFilter?"#dbeafe":"#fff",color:"#1e3a8a",maxWidth:120}}><option value="">ENERGIA: TUTTI</option><option value="SI">ENERGIA: SÌ</option><option value="NO">ENERGIA: NO</option></select>
                  </div>
                  </div>
                  <div style={{display:"flex",alignItems:"center",gap:7,flexWrap:"wrap"}}>
                    <h3 style={{ marginTop: 0, marginBottom: 0, fontSize: "clamp(15px, 4vw, 21px)", whiteSpace: "nowrap" }}>
                      Lista nominativi
                    </h3>
                    <span
                      style={{
                        color: "#dc2626",
                        fontSize: 17,
                        fontWeight: 950,
                      }}
                    >
                      {`${excludedStatusFilters.length ? candidates.filter(candidate => excludedStatusFilters.includes(candidate.status)).length : filteredCandidates.length} SU ${candidates.length}`}
                    </span>
                  </div>
                </div>

                <div className="recruiting-contact-list-controls">
                  <label
                    style={{
                      display: "grid",
                      gridTemplateColumns: "minmax(0, 1fr)",
                      alignItems: "center",
                      gap: 7,
                      fontSize: 11,
                      fontWeight: 900,
                      color: "#475569",
                    }}
                  >
                    <span>ORDINA</span>
                    <select
                      value={candidateSortMode}
                      onChange={(event) =>
                        setCandidateSortMode(
                          event.target.value as CandidateSortMode
                        )
                      }
                      style={{
                        ...inputStyle,
                        width: "100%",
                        minWidth: 0,
                        padding: "7px 9px",
                        fontSize: 12,
                        fontWeight: 800,
                        background: "white",
                      }}
                    >
                      <option value="priority_chronological">
                        Priorità + cronologico
                      </option>
                      <option value="chronological">
                        Cronologico
                      </option>
                      <option value="alphabetical">
                        Alfabetico
                      </option>
                      <option value="activity">
                        Per attività
                      </option>
                    </select>
                  </label>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "minmax(0, 1fr)",
                      alignItems: "start",
                      gap: 7,
                      fontSize: 11,
                      fontWeight: 900,
                      color: "#475569",
                    }}
                  >
                    <span style={{ paddingTop: 9 }}>ESCLUDI</span>
                    <details
                      ref={excludeFilterMenuRef}
                      style={{
                        position: "relative",
                        width: "100%",
                        minWidth: 0,
                        border: "1px solid #cbd5e1",
                        borderRadius: 9,
                        background: "#fff",
                        fontSize: 12,
                        fontWeight: 800,
                      }}
                    >
                      <summary
                        style={{
                          listStyle: "none",
                          cursor: "pointer",
                          padding: "8px 9px",
                          color:
                            excludedStatusFilters.length > 0
                              ? "#b91c1c"
                              : "#0f172a",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {excludedStatusFilters.length === 0
                          ? "Nessuno stato escluso"
                          : excludedStatusFilters.length === 1
                          ? getStatusDefinition(
                              excludedStatusFilters[0]
                            ).label
                          : `${excludedStatusFilters.length} stati esclusi`}
                      </summary>
                      <div
                        style={{
                          position: "absolute",
                          zIndex: 40,
                          top: "calc(100% + 4px)",
                          right: 0,
                          width: "max(260px, 100%)",
                          display: "grid",
                          gap: 6,
                          padding: 9,
                          border: "1px solid #cbd5e1",
                          borderRadius: 10,
                          background: "#fff",
                          boxShadow: "0 10px 28px rgba(15,23,42,.16)",
                          maxHeight: 300,
                          overflowY: "auto",
                        }}
                      >
                        {statusDefinitions.map((option) => {
                          const checked =
                            excludedStatusFilters.includes(option.code);
                          return (
                            <label
                              key={option.code}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                                padding: "7px 9px",
                                borderRadius: 8,
                                background: checked
                                  ? "#fee2e2"
                                  : option.background,
                                color: checked
                                  ? "#991b1b"
                                  : option.color,
                                border: `2px solid ${
                                  checked ? "#fca5a5" : option.border
                                }`,
                                fontWeight: 850,
                                cursor: "pointer",
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(event) => {
                                  const shouldExclude =
                                    event.target.checked;
                                  setExcludedStatusFilters((current) =>
                                    shouldExclude
                                      ? [...current, option.code]
                                      : current.filter(
                                          (status) =>
                                            status !== option.code
                                        )
                                  );
                                  if (
                                    shouldExclude &&
                                    statusFilter === option.code
                                  ) {
                                    setStatusFilter("");
                                    setForwardedToFilter("");
                                  }
                                }}
                              />
                              {option.label}
                            </label>
                          );
                        })}
                      </div>
                    </details>
                  </div>
                </div>
              </div>
              <div className="recruiting-contact-list-scroll">
                {filteredCandidates.map((candidate) => {
                  const active = candidate.id === selectedCandidateId;
                  const statusStyle =
                    getStatusDefinition(candidate.status);
                  const href = phoneHref(candidate.phone);

                  return (
                    <div
                      id={`recruiting-candidate-${candidate.id}`}
                      key={candidate.id}
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        openCandidateFullDetails(candidate.id)
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          openCandidateFullDetails(candidate.id);
                        }
                      }}
                      className="recruiting-candidate-card"
                      style={{
                        position: "relative",
                        textAlign: "center",
                        border: `${candidate.waitingRoomNew ? 5 : 4}px solid ${statusStyle.border}`,
                        background: candidate.status === "KO"
                          ? "#fee2e2"
                          : candidate.status === "DA_CHIAMARE"
                          ? "#fef9c3"
                          : candidate.waitingRoomNew
                          ? statusStyle.background
                          : "#ffffff",
                        boxShadow: candidate.waitingRoomNew
                          ? `0 0 0 3px ${statusStyle.border}55, 0 8px 18px rgba(15,23,42,.14)`
                          : active
                          ? "0 0 0 3px rgba(37,99,235,.22)"
                          : "0 2px 7px rgba(15,23,42,.06)",
                        borderRadius: 10,
                        padding: 5,
                        cursor: "pointer",
                        fontFamily: "inherit",
                        fontSize: 12,
                        lineHeight: 1.2,
                      }}
                    >
                      <div style={{ minWidth: 0, paddingRight: (candidate.missedCall&&(candidate.contactMood==="happy"||candidate.contactMood==="sad"))?"min(44%,200px)":(candidate.missedCall||candidate.contactMood==="happy"||candidate.contactMood==="sad")?"min(22%,100px)":0,paddingLeft:(candidate.missedCall&&(candidate.contactMood==="happy"||candidate.contactMood==="sad"))?"min(44%,200px)":(candidate.missedCall||candidate.contactMood==="happy"||candidate.contactMood==="sad")?"min(22%,100px)":0, textAlign: "center" }}>
                        {(candidate.contactMood==="happy"||candidate.contactMood==="sad")&&<button type="button" title="Apri commento faccina" onClick={e=>{e.stopPropagation();void openMoodNote(candidate);}} onKeyDown={e=>e.stopPropagation()} aria-label={candidate.contactMood==="happy"?"Faccina felice":"Faccina triste"} style={{position:"absolute",top:5,right:12,width:"min(20%,62px)",height:44,display:"grid",placeItems:"center",color:"#ffffff",background:candidate.contactMood==="happy"?"#16a34a":"#dc2626",border:"1px solid "+(candidate.contactMood==="happy"?"#86efac":"#fca5a5"),borderRadius:12,cursor:"pointer",padding:0}}><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="9.5"/><circle cx="8.5" cy="9" r=".8" fill="currentColor"/><circle cx="15.5" cy="9" r=".8" fill="currentColor"/><path d={candidate.contactMood==="happy"?"M7.5 13.5 Q12 20 16.5 13.5":"M7.5 17 Q12 10.5 16.5 17"}/></svg></button>}
                        {candidate.missedCall&&<div role="img" aria-label="Chiamata senza risposta" title="Chiamata senza risposta" style={{position:"absolute",top:5,right:(candidate.contactMood==="happy"||candidate.contactMood==="sad")?"calc(min(20%,62px) + 16px)":12,width:"min(20%,62px)",height:44,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:3,color:"#dc2626",background:"#ffffff",border:"1px solid #fca5a5",borderRadius:12}}><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7c5-5 13-5 18 0l-3 4-4-2V6h-4v3l-4 2z"/><path d="m9 14 6 6m0-6-6 6"/></svg><span style={{fontSize:7,fontWeight:800,lineHeight:1.1}}>NON RISPOSTO</span></div>}
                        <div
                          style={{
                            fontWeight: 700,
                            fontSize: 16,
                          }}
                        >
                          {candidate.fullName}
                        </div>

                        <div
                          style={{
                            marginTop: 2,
                            color: "#dc2626",
                            fontSize: 12,
                            fontWeight: 700,
                          }}
                        >
                          <span>
                            {(candidate.operationalZone || "ZONA NON INDICATA").toLocaleUpperCase("it")}
                          </span>
                          {(candidate.provinceCode || candidate.region) && (
                            <span
                              style={{
                                marginLeft: 7,
                                color: "#475569",
                                fontWeight: 800,
                              }}
                            >
                              {candidate.provinceCode
                                ? `· ${candidate.provinceCode}`
                                : ""}
                              {candidate.region
                                ? ` · ${candidate.region.toLocaleUpperCase("it")}`
                                : ""}
                            </span>
                          )}
                        </div>

                        <div
                          style={{
                            marginTop: 1,
                            fontSize: 12,
                            fontWeight: 700,
                          }}
                        >
                          Settore energia:{" "}
                          {candidate.sectorEnergy
                            ? `SI${candidate.companyName ? ` · ${candidate.companyName}` : ""}`
                            : `NO${candidate.sectorOther ? ` · ${candidate.sectorOther}` : ""}`}
                        </div>
                      </div>

                      <div className="recruiting-candidate-footer" onClick={event=>event.stopPropagation()} style={{gridColumn:"1 / -1",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:3,paddingTop:3,borderTop:"1px solid #e2e8f0",minWidth:0}}>
                        <div style={{display:"grid",gridTemplateColumns:"repeat(8,minmax(0,32px))",justifyContent:"center",alignItems:"center",columnGap:6,rowGap:8,maxWidth:"100%",width:"100%",boxSizing:"border-box"}}>
                                                  <button
                          type="button"
                          title={
                            candidate.isFavorite
                              ? "Rimuovi dai preferiti"
                              : "Aggiungi ai preferiti"
                          }
                          aria-label={
                            candidate.isFavorite
                              ? `Rimuovi ${candidate.fullName} dai preferiti`
                              : `Aggiungi ${candidate.fullName} ai preferiti`
                          }
                          onClick={(event) => {
                            event.stopPropagation();
                            void toggleCandidateFavorite(candidate);
                          }}
                          style={{
                            position: "static",
                            
                            
                            zIndex: 3,
                            width: 32,
                            height: 32,
                            padding: 0,
                            borderRadius: 999,
                            border: candidate.isFavorite
                              ? "1px solid #f59e0b"
                              : "1px solid #cbd5e1",
                            background: candidate.isFavorite
                              ? "#fef3c7"
                              : "#ffffff",
                            color: candidate.isFavorite
                              ? "#d97706"
                              : "#94a3b8",
                            fontSize: 20,
                            lineHeight: 1,
                            cursor: "pointer",
                            display: "grid",
                            placeItems: "center",
                            boxShadow: "0 2px 7px rgba(15,23,42,.08)",
                          }}
                        >
                          {candidate.isFavorite ? "★" : "☆"}
                        </button>
                        <button type="button"
                          title={candidate.isHighlighted?"Rimuovi evidenza temporanea":"Evidenzia temporaneamente"}
                          aria-label={(candidate.isHighlighted?"Rimuovi fulmine da ":"Aggiungi fulmine a ")+candidate.fullName}
                          onClick={event=>{event.stopPropagation();void toggleCandidateHighlight(candidate);}}
                          style={{position:"static",zIndex:3,width:32,height:32,padding:0,borderRadius:999,border:candidate.isHighlighted?"1px solid #7c3aed":"1px solid #cbd5e1",background:candidate.isHighlighted?"#ede9fe":"#fff",color:candidate.isHighlighted?"#7c3aed":"#94a3b8",fontSize:19,cursor:"pointer"}}>
                          ⚡
                        </button>


                                                  <div
                          style={{
                            display: "contents",
                          }}
                        >
                          {candidate.phone ? (
                            <>
                              <a
                                href={href}
                                onClick={(event) => event.stopPropagation()}
                                style={{
                                  color: "#111827",
                                  textDecoration: "underline",
                                  fontSize: 12,
                                  fontWeight: 700,
                                  gridColumn: "1 / -1",
                                  gridRow: 1,
                                  textAlign: "center",
                                  justifySelf: "center",
                                }}
                              >
                                {candidate.phone}
                              </a>
                              <a
                                href={href}
                                aria-label={`Chiama ${candidate.fullName}`}
                                title="Chiama"
                                onClick={(event) => event.stopPropagation()}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  width: 30,
                                  height: 30,
                                  borderRadius: 999,
                                  background: "#dcfce7",
                                  border: "1px solid #86efac",
                                  color: "#166534",
                                  textDecoration: "none",
                                  fontSize: 16,
                                }}
                              >
                                ☎
                              </a>
                            </>
                          ) : (
                            <span style={{ color: "#64748b", fontSize: 12 }}>
                              Telefono non indicato
                            </span>
                          )}

                          {candidate.email && (
                            <>
                              <a
                                href={emailHref(candidate.email)}
                                aria-label={`Invia email a ${candidate.fullName}`}
                                title={`Invia email a ${candidate.email}`}
                                onClick={(event) => event.stopPropagation()}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  width: 30,
                                  height: 30,
                                  borderRadius: 999,
                                  background: "#dbeafe",
                                  border: "1px solid #93c5fd",
                                  color: "#1d4ed8",
                                  textDecoration: "none",
                                  fontSize: 16,
                                }}
                              >
                                ✉
                              </a>
                              <CopyEmailButton email={candidate.email} />
                            </>
                          )}
                          {findCvForContact(candidate) && (
                            <button type="button" disabled={cvLoading}
                              title={"Apri CV di " + candidate.fullName}
                              aria-label={"Curriculum allegato di " + candidate.fullName}
                              onClick={event => { event.stopPropagation(); const cv = findCvForContact(candidate); if (cv) void showCv(cv.source_candidate_id, candidate.fullName); }}
                              style={{ display: "inline-flex", alignItems: "center", justifyContent: "center",
                                width: 32, height: 32, borderRadius: 999, background: "#e0f2fe",
                                border: "1px solid #7dd3fc", color: "#0369a1", fontSize: 16, cursor: "pointer" }}>
                              📎
                            </button>
                          )}{cvSummaryPresence[candidate.id] && <button type="button" title="Apri riassunto CV salvato" aria-label="Apri riassunto CV salvato" onClick={e=>{e.stopPropagation();void openCvSummary(candidate);}} style={{display:"inline-flex",alignItems:"center",justifyContent:"center",width:32,height:32,padding:0,borderRadius:8,border:"1px solid #16a34a",background:"#16a34a",color:"#fff",cursor:"pointer"}}><svg aria-hidden="true" width="22" height="22" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round">{[0,60,120,180,240,300].map(angle=><path key={angle} transform={`rotate(${angle} 24 24)`} d="M24 7 C14 1 5 10 9 20 L24 29 L33 24 L33 14 L24 9 L15 14 L15 24"/>)}</svg></button>}
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              void showCandidateOnMap(candidate);
                            }}
                            disabled={mapCandidateBusyId === candidate.id}
                            aria-label={`Mostra ${candidate.fullName} nella mappa con gli agenti attivi`}
                            title="Apri nella mappa Recruiting con gli agenti attivi"
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              width: 32,
                              height: 32,
                              borderRadius: 999,
                              background: "#fef3c7",
                              border: "1px solid #fbbf24",
                              color: "#92400e",
                              fontSize: 17,
                              cursor: mapCandidateBusyId === candidate.id ? "wait" : "pointer",
                              opacity: mapCandidateBusyId === candidate.id ? 0.6 : 1,
                            }}
                          >
                            📍
                          </button>
                        </div>


                        </div>
                      <div
                        className="recruiting-status-column"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {calledByMeCandidateIds.has(candidate.id) && (
                          <div
                            style={{
                              width: "100%",
                              boxSizing: "border-box",
                              marginBottom: 7,
                              padding: "6px 8px",
                              borderRadius: 8,
                              background: "#ede9fe",
                              color: "#6d28d9",
                              border: "1px solid #c4b5fd",
                              fontSize: 10,
                              fontWeight: 900,
                              textAlign: "center",
                            }}
                          >
                            CHIAMATO DA ME
                          </div>
                        )}

                        <details className="recruiting-status-menu">
                          <summary
                            aria-label={`Stato di ${candidate.fullName}`}
                            style={{
                              width: "100%",
                              boxSizing: "border-box",
                              borderRadius: 9,
                              padding: "3px 7px",
                              fontSize: 11,
                              fontWeight: 900,
                              border: `1px solid ${statusStyle.border}`,
                              background: statusStyle.background,
                              color: statusStyle.color,
                              cursor: "pointer",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                            }}
                          >
                            <span>{statusStyle.label}</span>
                            <span>▾</span>
                          </summary>

                          <div className="recruiting-status-options">
                            {statusDefinitions.map((option) => (
                              <button
                                key={option.code}
                                type="button"
                                className="recruiting-status-option"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void updateCandidateStatusFromList(
                                    candidate,
                                    option.code
                                  );
                                  event.currentTarget
                                    .closest("details")
                                    ?.removeAttribute("open");
                                }}
                                style={{
                                  border: `1px solid ${option.border}`,
                                  background: option.background,
                                  color: option.color,
                                }}
                              >
                                {option.label}
                              </button>
                            ))}
                          </div>
                        </details>

                        {candidate.status === "INOLTRATO_A" && (
                          <div
                            style={{
                              width: "100%",
                              marginTop: 8,
                              padding: 8,
                              boxSizing: "border-box",
                              borderRadius: 9,
                              background: "#eef2ff",
                              border: "1px solid #c7d2fe",
                            }}
                          >
                            <label
                              style={{
                                display: "block",
                                marginBottom: 5,
                                color: "#4338ca",
                                fontSize: 10,
                                fontWeight: 900,
                              }}
                            >
                              INOLTRATO A
                            </label>
                            <select
                              value={
                                forwardedNewCandidateId === candidate.id
                                  ? "__NEW__"
                                  : forwardedManagerCandidateId === candidate.id
                                  ? "__MANAGE__"
                                  : candidate.forwardedTo
                              }
                              onChange={(event) => {
                                event.stopPropagation();
                                const value = event.target.value;

                                if (value === "__NEW__") {
                                  closeForwardedRecipientManager();
                                  beginNewForwardedRecipient(candidate.id);
                                  return;
                                }

                                if (value === "__MANAGE__") {
                                  openForwardedRecipientManager(candidate.id);
                                  return;
                                }

                                closeForwardedRecipientManager();
                                setForwardedNewCandidateId(null);
                                setForwardedNewName("");
                                void updateCandidateForwardedTo(
                                  candidate,
                                  value
                                );
                              }}
                              style={{
                                ...inputStyle,
                                padding: "7px 8px",
                                fontSize: 12,
                              }}
                            >
                              <option value="">Seleziona...</option>
                              {existingForwardedRecipients.map((name) => (
                                <option key={name} value={name}>
                                  {name}
                                </option>
                              ))}
                              <option value="__NEW__">
                                + Aggiungi nuovo nome
                              </option>
                              <option value="__MANAGE__">
                                ✏ Modifica / elimina suggerimenti
                              </option>
                            </select>

                            {forwardedNewCandidateId === candidate.id && (
                              <div
                                style={{
                                  display: "grid",
                                  gap: 6,
                                  marginTop: 7,
                                }}
                              >
                                <input
                                  value={forwardedNewName}
                                  onChange={(event) =>
                                    setForwardedNewName(
                                      event.target.value
                                    )
                                  }
                                  placeholder="Scrivi il nuovo nome"
                                  style={{
                                    ...inputStyle,
                                    padding: "7px 8px",
                                    fontSize: 12,
                                  }}
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    void saveNewForwardedRecipient(
                                      candidate
                                    )
                                  }
                                  style={{
                                    ...buttonStyle,
                                    padding: "7px 9px",
                                    background: "#4f46e5",
                                    color: "white",
                                    fontSize: 11,
                                  }}
                                >
                                  Salva nome
                                </button>
                              </div>
                            )}

                            {forwardedManagerCandidateId === candidate.id && (
                              <div
                                style={{
                                  display: "grid",
                                  gap: 7,
                                  marginTop: 7,
                                  padding: 7,
                                  borderRadius: 8,
                                  background: "white",
                                  border: "1px solid #c7d2fe",
                                }}
                              >
                                <div
                                  style={{
                                    display: "flex",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                    gap: 6,
                                  }}
                                >
                                  <strong style={{ fontSize: 11 }}>
                                    GESTISCI SUGGERIMENTI
                                  </strong>
                                  <button
                                    type="button"
                                    onClick={closeForwardedRecipientManager}
                                    style={{
                                      ...buttonStyle,
                                      padding: "4px 7px",
                                      background: "#e2e8f0",
                                      fontSize: 10,
                                    }}
                                  >
                                    CHIUDI
                                  </button>
                                </div>

                                {existingForwardedRecipients.map((name) => (
                                  <div
                                    key={name}
                                    style={{
                                      display: "grid",
                                      gridTemplateColumns: "minmax(0,1fr) auto auto",
                                      gap: 5,
                                      alignItems: "center",
                                    }}
                                  >
                                    {forwardedEditingOriginalName === name ? (
                                      <input
                                        value={forwardedEditingName}
                                        onChange={(event) =>
                                          setForwardedEditingName(
                                            event.target.value
                                          )
                                        }
                                        style={{
                                          ...inputStyle,
                                          padding: "6px 7px",
                                          fontSize: 11,
                                        }}
                                      />
                                    ) : (
                                      <div
                                        style={{
                                          minWidth: 0,
                                          overflow: "hidden",
                                          textOverflow: "ellipsis",
                                          fontSize: 11,
                                          fontWeight: 800,
                                        }}
                                      >
                                        {name}
                                      </div>
                                    )}

                                    {forwardedEditingOriginalName === name ? (
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() =>
                                          void renameForwardedRecipient()
                                        }
                                        style={{
                                          ...buttonStyle,
                                          padding: "5px 7px",
                                          background: "#16a34a",
                                          color: "white",
                                          fontSize: 10,
                                        }}
                                      >
                                        SALVA
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setForwardedEditingOriginalName(
                                            name
                                          );
                                          setForwardedEditingName(name);
                                        }}
                                        style={{
                                          ...buttonStyle,
                                          padding: "5px 7px",
                                          background: "#dbeafe",
                                          color: "#1d4ed8",
                                          fontSize: 10,
                                        }}
                                      >
                                        MODIFICA
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() =>
                                        void deleteForwardedRecipient(name)
                                      }
                                      style={{
                                        ...buttonStyle,
                                        padding: "5px 7px",
                                        background: "#fee2e2",
                                        color: "#b91c1c",
                                        fontSize: 10,
                                      }}
                                    >
                                      ELIMINA
                                    </button>
                                  </div>
                                ))}

                                {!existingForwardedRecipients.length && (
                                  <div
                                    style={{
                                      color: "#64748b",
                                      fontSize: 11,
                                    }}
                                  >
                                    Nessun suggerimento salvato.
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      </div>
                      {latestNoteByCandidateId.get(candidate.id) && (() => {
                        const note = latestNoteByCandidateId.get(candidate.id)!;
                        const expanded = expandedLatestNoteIds.has(candidate.id);
                        return (
                          <div onClick={event => event.stopPropagation()}
                            style={{ minWidth: 0, marginTop: 1, padding: "3px 6px", background: "#eef2ff",
                              border: "1px solid #c7d2fe", borderRadius: 8, textAlign: "left",
                              display: "flex", alignItems: "flex-start", gap: 7 }}>
                            <span aria-hidden="true" style={{ color: "#4f46e5", fontSize: 15 }}>▤</span>
                            <div style={{ flex: 1, minWidth: 0, color: "#1e293b", fontSize: 11, lineHeight: 1.2 }}>
                              <strong>Ultima nota ({note.noteDate ? note.noteDate.slice(0, 10).split("-").reverse().join("/") : "data non disponibile"}): </strong>
                              <span style={expanded ? { whiteSpace: "pre-wrap", overflowWrap: "anywhere" } : {
                                display: "-webkit-box", WebkitLineClamp: 1, WebkitBoxOrient: "vertical",
                                overflow: "hidden", overflowWrap: "anywhere", whiteSpace: "pre-wrap"
                              }}>{note.noteText}</span>
                            </div>
                            <button type="button" aria-label={expanded ? "Riduci nota" : "Espandi nota"}
                              title={expanded ? "Mostra anteprima" : "Leggi tutta la nota"}
                              onClick={event => { event.stopPropagation(); setExpandedLatestNoteIds(previous => {
                                const next = new Set(previous);
                                if (next.has(candidate.id)) next.delete(candidate.id); else next.add(candidate.id);
                                return next;
                              }); }}
                              style={{ border: 0, background: "#dbeafe", color: "#1d4ed8", borderRadius: 7,
                                cursor: "pointer", padding: "3px 7px", flexShrink: 0, fontWeight: 900 }}>
                              {expanded ? "⌃" : "⌄"}
                            </button>
                          </div>
                        );
                      })()}
                    </div>
                  );
                })}

                {!filteredCandidates.length && (
                  <div style={{ padding: 16, textAlign: "center", color: "#64748b" }}>Nessun contatto trovato.</div>
                )}
              </div>
            </div>

            <div
              id="recruiting-contact-detail"
              className="recruiting-contact-detail"
              style={{ display: "flex", flexDirection: "column", gap: 14 }}
            >
              {!selectedCandidate ? (
                <div style={cardStyle}>Seleziona un contatto per aprire la scheda.</div>
              ) : (
                <>
                  <div style={cardStyle}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                      <h3 style={{ margin: 0 }}>Scheda contatto</h3>
                      <div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:16,padding:"8px 0",flexBasis:"100%"}}>
                      {(["happy","sad","missed"] as const).map(kind=>{const active=kind==="missed"?!!selectedCandidate.missedCall:selectedCandidate.contactMood===kind;const color=kind==="happy"?"#15803d":"#b91c1c";const label=kind==="happy"?"Faccina felice":kind==="sad"?"Faccina triste":"Chiamata senza risposta";return <button key={kind} type="button" aria-label={label} title={label} aria-pressed={active} disabled={kind==="missed"?missedCallSaving:moodSaving} onClick={()=>{if(kind==="missed")void toggleMissedCall(selectedCandidate);else void saveContactMood(selectedCandidate,active?"none":kind);}} style={{width:58,height:58,display:"grid",placeItems:"center",padding:0,borderRadius:14,border:active?"2px solid "+color:"1px solid #e2e8f0",background:active?(kind==="happy"?"#16a34a":kind==="sad"?"#dc2626":"#ffffff"):"#f8fafc",color:active&&kind!=="missed"?"#ffffff":color,transform:active?"scale(1.16)":"scale(1)",opacity:active?1:.65,boxShadow:active?"0 3px 10px "+color+"33":"none",transition:"transform .15s,background .15s,opacity .15s",cursor:"pointer"}}><svg width={active?39:32} height={active?39:32} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{kind==="missed"?<><path d="M3 7c5-5 13-5 18 0l-3 4-4-2V6h-4v3l-4 2z"/><path d="m9 14 6 6m0-6-6 6"/></>:<><circle cx="12" cy="12" r="9.5"/><circle cx="8.5" cy="9" r=".8" fill="currentColor"/><circle cx="15.5" cy="9" r=".8" fill="currentColor"/><path d={kind==="happy"?"M7.5 13.5 Q12 20 16.5 13.5":"M7.5 17 Q12 10.5 16.5 17"}/></>}</svg></button>;})}
                      </div>
                      <div style={{display:"flex",justifyContent:"center",alignItems:"center",flexWrap:"wrap",gap:8,flexBasis:"100%",padding:"0 0 8px"}}>
                      <button type="button" aria-label="Aggiungi alla lista da richiamare" title={selectedCandidate.callbackRequestedAt?"Già nella lista da richiamare":"Aggiungi alla lista da richiamare"} aria-pressed={!!selectedCandidate.callbackRequestedAt} disabled={callbackBusy || !!selectedCandidate.callbackRequestedAt} onClick={()=>void changeCallback(selectedCandidate)} style={{...buttonStyle,minHeight:40,background:selectedCandidate.callbackRequestedAt?"#ea580c":"#f8fafc",color:selectedCandidate.callbackRequestedAt?"white":"#334155",border:"1px solid #cbd5e1"}}><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="18" rx="3"/><path d="M7 2v4m10-4v4M2 9h20M6 13q6-5 12 0l-2 3-3-1v-2h-2v2l-3 1z"/></svg></button>
                      {findCvForContact(selectedCandidate) && (
                        <button type="button" disabled={cvLoading}
                          title="Visualizza curriculum allegato"
                          onClick={() => { const cv = findCvForContact(selectedCandidate); if (cv) void showCv(cv.source_candidate_id, selectedCandidate.fullName); }}
                          style={{ ...buttonStyle, padding: "7px 14px", minHeight:40, fontSize:14, background: "#e0f2fe", color: "#0369a1", border: "1px solid #7dd3fc" }}>
                          📎 CV
                        </button>
                      )}{findCvForContact(selectedCandidate) && cvSummaryButton(findCvForContact(selectedCandidate)!.source_candidate_id,true)}
                      <button type="button" style={{...buttonStyle,minHeight:40,fontSize:14,padding:"7px 14px",background:cvSummaryPresence[selectedCandidate.id]?"#16a34a":"#ffffff",color:cvSummaryPresence[selectedCandidate.id]?"#ffffff":"#334155",border:cvSummaryPresence[selectedCandidate.id]?"1px solid #16a34a":"1px solid #cbd5e1"}} onClick={()=>void openCvSummary(selectedCandidate)}>RIASSUNTO CV</button>
                      </div>




                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          onClick={() =>
                            void toggleCandidateFavorite(selectedCandidate)
                          }
                          title={
                            selectedCandidate.isFavorite
                              ? "Rimuovi dai preferiti"
                              : "Aggiungi ai preferiti"
                          }
                          style={{
                            ...buttonStyle,
                            padding: "7px 10px",
                            minWidth: 42,
                            background: selectedCandidate.isFavorite
                              ? "#fef3c7"
                              : "#f8fafc",
                            color: selectedCandidate.isFavorite
                              ? "#d97706"
                              : "#64748b",
                            border: selectedCandidate.isFavorite
                              ? "1px solid #f59e0b"
                              : "1px solid #cbd5e1",
                            fontSize: 16,
                          }}
                        >
                          {selectedCandidate.isFavorite
                            ? "★ PREFERITO"
                            : "☆ PREFERITO"}
                        </button>

                        <button type="button"
                          onClick={()=>void toggleCandidateHighlight(selectedCandidate)}
                          title={selectedCandidate.isHighlighted?"Rimuovi evidenza temporanea":"Evidenzia temporaneamente"}
                          style={{...buttonStyle,padding:"7px 10px",minWidth:42,background:selectedCandidate.isHighlighted?"#ede9fe":"#f8fafc",color:selectedCandidate.isHighlighted?"#7c3aed":"#64748b",border:selectedCandidate.isHighlighted?"1px solid #7c3aed":"1px solid #cbd5e1",fontSize:16}}>
                          ⚡ {selectedCandidate.isHighlighted?"EVIDENZIATO":"EVIDENZIA"}
                        </button>

                        <button
                          type="button"
                          disabled={!selectedNotes.length}
                          title={
                            selectedNotes.length
                              ? "Vai alla nota più recente"
                              : "Nessuna nota presente"
                          }
                          aria-label="Vai alla nota più recente"
                          onClick={() =>
                            document
                              .getElementById("recruiting-latest-note")
                              ?.scrollIntoView({
                                behavior: "smooth",
                                block: "start",
                              })
                          }
                          style={{
                            ...buttonStyle,
                            padding: "7px 10px",
                            minWidth: 42,
                            background: selectedNotes.length
                              ? "#e0f2fe"
                              : "#f1f5f9",
                            color: selectedNotes.length
                              ? "#0369a1"
                              : "#94a3b8",
                            border: "1px solid #bae6fd",
                            fontSize: 18,
                            lineHeight: 1,
                            opacity: selectedNotes.length ? 1 : 0.65,
                            cursor: selectedNotes.length
                              ? "pointer"
                              : "default",
                          }}
                        >
                          👁
                        </button>

                        {!contactEditMode ? (
                          <button
                            type="button"
                            onClick={() => setContactEditMode(true)}
                            style={{
                              ...buttonStyle,
                              padding: "5px 10px",
                              background: "#0f172a",
                              color: "white",
                            }}
                          >
                            MODIFICA
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditName(selectedCandidate.fullName);
                              setEditZone(selectedCandidate.operationalZone);
                              setEditProvinceCode(selectedCandidate.provinceCode);
                              setEditRegion(selectedCandidate.region);
                              setEditSectorEnergy(selectedCandidate.sectorEnergy);
                              setEditSectorOther(selectedCandidate.sectorOther);
                              setEditSectorCustom("");
                              setEditCompanyChoice(selectedCandidate.companyName || "");
                              setEditCompanyName("");
                              setEditPhone(selectedCandidate.phone);
                              setEditEmail(selectedCandidate.email);
                              setEditReferrer(selectedCandidate.referrer || "");
                              setContactEditMode(false);
                            }}
                            style={{
                              ...buttonStyle,
                              padding: "7px 10px",
                              background: "#e2e8f0",
                              color: "#334155",
                            }}
                          >
                            ANNULLA MODIFICA
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            void addCandidateToPhoneContacts(selectedCandidate)
                          }
                          style={{
                            ...buttonStyle,
                            padding: "7px 10px",
                            background: "#ecfdf5",
                            color: "#047857",
                            border: "1px solid #6ee7b7",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          📇 AGGIUNGI A RUBRICA
                        </button>

                        <button
                          type="button"
                          onClick={() => onAddToAgents?.(selectedCandidate)}
                          disabled={!onAddToAgents}
                          style={{
                            ...buttonStyle,
                            padding: "7px 10px",
                            background: "#f3e8ff",
                            color: "#6b21a8",
                            border: "1px solid #c084fc",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            opacity: onAddToAgents ? 1 : 0.55,
                          }}
                          title="Crea un nuovo agente usando i dati di questo contatto"
                        >
                          👤 AGGIUNGI AD AGENTI
                        </button>

                        <button
                          type="button"
                          disabled={mapCandidateBusyId === selectedCandidate.id}
                          onClick={() => void showCandidateOnMap(selectedCandidate)}
                          style={{
                            ...buttonStyle,
                            padding: "7px 10px",
                            background: "#dbeafe",
                            color: "#1d4ed8",
                            border: "1px solid #93c5fd",
                            opacity:
                              mapCandidateBusyId === selectedCandidate.id ? 0.65 : 1,
                          }}
                        >
                          {mapCandidateBusyId === selectedCandidate.id
                            ? "Posiziono..."
                            : "📍 MOSTRA IN MAPPA"}
                        </button>

                        <button
                          type="button"
                          onClick={() => setDeleteCandidatePromptOpen(true)}
                          style={{ ...buttonStyle, padding: "7px 10px", background: "#fee2e2", color: "#991b1b" }}
                        >
                          Elimina contatto
                        </button>
                      </div>
                    </div>

                    {!contactEditMode ? (
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns:
                            "repeat(auto-fit,minmax(min(100%,160px),1fr))",
                          gap: 8,
                          marginTop: 14,
                          padding: 10,
                          border: "1px solid #e2e8f0",
                          borderRadius: 12,
                          background: "#f8fafc",
                        }}
                      >
                        <div style={{border:"1px solid #f59e0b",borderRadius:9,padding:"10px 12px",background:"#ffffff",minWidth:0,overflowWrap:"anywhere",gridColumn:"1 / -1"}}>
                          <label style={{...labelStyle,fontSize:10,fontWeight:600,letterSpacing:".045em",textTransform:"uppercase",color:"#64748b",marginBottom:5,display:"block"}}>Nome e cognome</label>
                          <div style={{ fontWeight: 800,fontSize:22,color:"#17365d",overflowWrap:"anywhere" }}>
                            {selectedCandidate.fullName}
                          </div>
                        </div>

                        <div style={{border:"1px solid #f59e0b",borderRadius:9,padding:"10px 12px",background:"#ffffff",minWidth:0,overflowWrap:"anywhere"}}>
                          <label style={{...labelStyle,fontSize:10,fontWeight:600,letterSpacing:".045em",textTransform:"uppercase",color:"#64748b",marginBottom:5,display:"block"}}>Città / zona operativa</label>
                          <div style={{ fontWeight: 600 }}>
                            {(selectedCandidate.operationalZone || "—").toLocaleUpperCase("it")}
                          </div>
                        </div>

                        <div style={{border:"1px solid #f59e0b",borderRadius:9,padding:"10px 12px",background:"#ffffff",minWidth:0,overflowWrap:"anywhere"}}>
                          <label style={{...labelStyle,fontSize:10,fontWeight:600,letterSpacing:".045em",textTransform:"uppercase",color:"#64748b",marginBottom:5,display:"block"}}>Provincia</label>
                          <div style={{ fontWeight: 600 }}>
                            {(selectedCandidate.provinceCode || "—").toLocaleUpperCase("it")}
                          </div>
                        </div>

                        <div style={{border:"1px solid #f59e0b",borderRadius:9,padding:"10px 12px",background:"#ffffff",minWidth:0,overflowWrap:"anywhere"}}>
                          <label style={{...labelStyle,fontSize:10,fontWeight:600,letterSpacing:".045em",textTransform:"uppercase",color:"#64748b",marginBottom:5,display:"block"}}>Regione</label>
                          <div style={{ fontWeight: 600 }}>
                            {(selectedCandidate.region || "—").toLocaleUpperCase("it")}
                          </div>
                        </div>

                        <div style={{border:"1px solid #f59e0b",borderRadius:9,padding:"10px 12px",background:"#ffffff",minWidth:0,overflowWrap:"anywhere"}}>
                          <label style={{...labelStyle,fontSize:10,fontWeight:600,letterSpacing:".045em",textTransform:"uppercase",color:"#64748b",marginBottom:5,display:"block"}}>Settore energia</label>
                          <div style={{ fontWeight: 600,color:selectedCandidate.sectorEnergy?"#15803d":"#991b1b" }}>
                            {selectedCandidate.sectorEnergy
                              ? `SI${selectedCandidate.companyName ? ` · ${selectedCandidate.companyName}` : ""}`
                              : `NO${selectedCandidate.sectorOther ? ` · ${selectedCandidate.sectorOther}` : ""}`}
                          </div>
                        </div>

                        <div style={{border:"1px solid #f59e0b",borderRadius:9,padding:"10px 12px",background:"#ffffff",minWidth:0,overflowWrap:"anywhere"}}>
                          <label style={{...labelStyle,fontSize:10,fontWeight:600,letterSpacing:".045em",textTransform:"uppercase",color:"#64748b",marginBottom:5,display:"block"}}>Numero di telefono</label>
                          {selectedCandidate.phone ? (
                            <a
                              href={phoneHref(selectedCandidate.phone)}
                              style={{
                                color: "#1d4ed8",
                                textDecoration: "underline",
                                fontWeight: 600,
                              }}
                            >
                              {selectedCandidate.phone}
                            </a>
                          ) : (
                            <div>—</div>
                          )}
                        </div>

                        <div style={{ border:"1px solid #f59e0b",borderRadius:9,padding:"10px 12px",background:"#ffffff",minWidth:0,overflowWrap:"anywhere",gridColumn:"1 / -1" }}>
                          <label style={{...labelStyle,fontSize:10,fontWeight:600,letterSpacing:".045em",textTransform:"uppercase",color:"#64748b",marginBottom:5,display:"block"}}>Email</label>
                          {selectedCandidate.email ? (
                            <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                              <a
                                href={emailHref(selectedCandidate.email)}
                                style={{
                                  color: "#1d4ed8",
                                  textDecoration: "underline",
                                  fontWeight: 600,
                                  overflowWrap: "anywhere",
                                  wordBreak: "break-word",
                                  minWidth: 0,
                                }}
                              >
                                {selectedCandidate.email}
                              </a>
                              <CopyEmailButton email={selectedCandidate.email} />
                            </div>
                          ) : (
                            <div>—</div>
                          )}
                        </div>

                        {selectedCandidate.contactScope === "external" && (
                          <div style={{border:"1px solid #f59e0b",borderRadius:9,padding:"10px 12px",background:"#ffffff",minWidth:0,overflowWrap:"anywhere"}}>
                            <label style={{...labelStyle,fontSize:10,fontWeight:600,letterSpacing:".045em",textTransform:"uppercase",color:"#64748b",marginBottom:5,display:"block"}}>Segnalatore</label>
                            <div style={{ fontWeight: 600 }}>
                              {selectedCandidate.referrer || "—"}
                            </div>
                          </div>
                        )}

                        <div style={{border:"1px solid #f59e0b",borderRadius:9,padding:"10px 12px",background:"#ffffff",minWidth:0,overflowWrap:"anywhere"}}>
                          <label style={{...labelStyle,fontSize:10,fontWeight:600,letterSpacing:".045em",textTransform:"uppercase",color:"#64748b",marginBottom:5,display:"block"}}>Chiamato da me</label>
                          <div style={{ fontWeight: 600,color:calledByMeCandidateIds.has(selectedCandidate.id)?"#15803d":"#991b1b" }}>
                            {calledByMeCandidateIds.has(selectedCandidate.id)
                              ? "SI"
                              : "NO"}
                          </div>
                        </div>

                        <div style={{border:"1px solid #f59e0b",borderRadius:9,padding:"10px 12px",background:"#ffffff",minWidth:0,overflowWrap:"anywhere"}}>
                          <label style={{...labelStyle,fontSize:10,fontWeight:600,letterSpacing:".045em",textTransform:"uppercase",color:"#64748b",marginBottom:5,display:"block"}}>Stato</label>
                          <div
                            style={{
                              display: "inline-block",
                              padding: "7px 10px",
                              borderRadius: 9,
                              border: `1px solid ${getStatusDefinition(selectedCandidate.status).border}`,
                              background:
                                getStatusDefinition(selectedCandidate.status)
                                  .background,
                              color:
                                getStatusDefinition(selectedCandidate.status)
                                  .color,
                              fontWeight: 600,
                            }}
                          >
                            {getStatusDefinition(selectedCandidate.status).label}
                          </div>
                        </div>

                        {selectedCandidate.status === "INOLTRATO_A" && (
                          <div style={{border:"1px solid #f59e0b",borderRadius:9,padding:"10px 12px",background:"#ffffff",minWidth:0,overflowWrap:"anywhere"}}>
                            <label style={{...labelStyle,fontSize:10,fontWeight:600,letterSpacing:".045em",textTransform:"uppercase",color:"#64748b",marginBottom:5,display:"block"}}>Inoltrato a</label>
                            <div style={{ fontWeight: 600 }}>
                              {selectedCandidate.forwardedTo || "—"}
                            </div>
                          </div>
                        )}

                      </div>
                    ) : (
                      <>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns:
                              "repeat(auto-fit,minmax(190px,1fr))",
                            gap: 10,
                            marginTop: 14,
                          }}
                        >
                          <div>
                            <label style={labelStyle}>Nome e cognome</label>
                            <input
                              value={editName}
                              onChange={(e) =>
                                setEditName(
                                  e.target.value.toLocaleUpperCase("it")
                                )
                              }
                              style={{
                                ...inputStyle,
                                textTransform: "uppercase",
                              }}
                            />
                          </div>

                          <div>
                            <label style={labelStyle}>
                              Città / zona operativa
                            </label>
                            <input
                              value={editZone}
                              onChange={(e) =>
                                setEditZone(
                                  e.target.value.toLocaleUpperCase("it")
                                )
                              }
                              onBlur={(e) =>
                                void autofillEditGeography(
                                  e.currentTarget.value
                                )
                              }
                              style={{
                                ...inputStyle,
                                textTransform: "uppercase",
                              }}
                            />
                          </div>

                          <div>
                            <label style={labelStyle}>Provincia</label>
                            <input
                              value={editProvinceCode}
                              maxLength={2}
                              placeholder="PG"
                              onChange={(e) => {
                                const code = normalizeProvinceCode(
                                  e.target.value
                                );
                                setEditProvinceCode(code);
                                const automaticRegion =
                                  regionFromProvinceCode(code);
                                if (automaticRegion) {
                                  setEditRegion(automaticRegion);
                                }
                              }}
                              style={{
                                ...inputStyle,
                                textTransform: "uppercase",
                                fontWeight: 900,
                              }}
                            />
                          </div>

                          <div>
                            <label style={labelStyle}>Regione</label>
                            <select
                              value={editRegion}
                              onChange={(e) =>
                                setEditRegion(e.target.value)
                              }
                              style={{
                                ...inputStyle,
                                textTransform: "uppercase",
                              }}
                            >
                              <option value="">SELEZIONA REGIONE...</option>
                              {ITALIAN_REGIONS.map((region) => (
                                <option key={region} value={region}>
                                  {region.toLocaleUpperCase("it")}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label style={labelStyle}>Settore energia</label>
                            <select
                              value={editSectorEnergy ? "SI" : "NO"}
                              onChange={(e) => {
                                const isEnergy =
                                  e.target.value === "SI";
                                setEditSectorEnergy(isEnergy);
                                if (!isEnergy) {
                                  setEditCompanyChoice("");
                                  setEditCompanyName("");
                                } else if (
                                  selectedCandidate?.companyName
                                ) {
                                  setEditCompanyChoice(
                                    selectedCandidate.companyName
                                  );
                                }
                              }}
                              style={inputStyle}
                            >
                              <option value="SI">SI</option>
                              <option value="NO">NO</option>
                            </select>
                          </div>

                          {editSectorEnergy ? (
                            <div>
                              <label style={labelStyle}>Azienda</label>
                              <input
                                list="recruiting-company-options-edit"
                                value={editCompanyName || editCompanyChoice}
                                onChange={(e) => {
                                  setEditCompanyName(e.target.value);
                                  setEditCompanyChoice("");
                                }}
                                placeholder="Scrivi o seleziona un'azienda"
                                style={inputStyle}
                              />
                              <datalist id="recruiting-company-options-edit">
                                {existingCompanies.map((company) => (
                                  <option key={company} value={company} />
                                ))}
                              </datalist>
                            </div>
                          ) : (
                            <div>
                              <label style={labelStyle}>
                                Settore attuale
                              </label>
                              <select
                                value={editSectorOther}
                                onChange={(e) => {
                                  setEditSectorOther(e.target.value);
                                  if (e.target.value !== "__ALTRO__") {
                                    setEditSectorCustom("");
                                  }
                                }}
                                style={inputStyle}
                              >
                                <option value="">
                                  SELEZIONA SETTORE...
                                </option>
                                {existingOtherSectors.map((sector) => (
                                  <option key={sector} value={sector}>
                                    {sector}
                                  </option>
                                ))}
                                <option value="__ALTRO__">
                                  ALTRO / NUOVO SETTORE
                                </option>
                              </select>

                              {editSectorOther === "__ALTRO__" && (
                                <input
                                  value={editSectorCustom}
                                  onChange={(e) =>
                                    setEditSectorCustom(e.target.value)
                                  }
                                  placeholder="Scrivi il nuovo settore"
                                  autoFocus
                                  style={{
                                    ...inputStyle,
                                    marginTop: 8,
                                  }}
                                />
                              )}
                            </div>
                          )}

                          {selectedCandidate.contactScope === "external" && (
                            <div>
                              <label style={labelStyle}>Segnalatore</label>
                              <input
                                list="recruiting-referrer-options-edit"
                                value={editReferrer}
                                onChange={(e) =>
                                  setEditReferrer(e.target.value)
                                }
                                placeholder="Scrivi o seleziona un segnalatore"
                                style={inputStyle}
                              />
                              <datalist id="recruiting-referrer-options-edit">
                                {existingReferrers.map((referrer) => (
                                  <option key={referrer} value={referrer} />
                                ))}
                              </datalist>
                            </div>
                          )}

                          <div>
                            <label style={labelStyle}>
                              Numero di telefono
                            </label>
                            <input
                              value={editPhone}
                              onChange={(e) =>
                                setEditPhone(e.target.value)
                              }
                              style={inputStyle}
                            />
                          </div>

                          <div>
                            <label style={labelStyle}>Email</label>
                            <input
                              type="email"
                              value={editEmail}
                              onChange={(e) =>
                                setEditEmail(e.target.value)
                              }
                              style={inputStyle}
                            />
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void saveCandidate()}
                          style={{
                            ...buttonStyle,
                            marginTop: 12,
                            background: "#2563eb",
                            color: "white",
                            opacity: busy ? 0.6 : 1,
                          }}
                        >
                          Salva modifiche
                        </button>
                      </>
                    )}
                  </div>

                  <div className="recruiting-detail-bottom-layout">
                    <div style={cardStyle}>
                      <h3 style={{ marginTop: 0 }}>Note del contatto</h3>
                      <div style={{ display: "grid", gap: 10 }}>
                        <div
                          style={{
                            display: "flex",
                            gap: 12,
                            alignItems: "end",
                            flexWrap: "wrap",
                          }}
                        >
                          <div style={{ width: 220, maxWidth: "100%" }}>
                            <label style={labelStyle}>Data nota</label>
                            <input
                              type="date"
                              value={noteDate}
                              onChange={(e) => setNoteDate(e.target.value)}
                              style={inputStyle}
                            />
                          </div>

                          <div
                            style={{
                              display: "flex",
                              gap: 8,
                              alignItems: "end",
                              flexWrap: "wrap",
                              flex: "1 1 360px",
                            }}
                          >
                            <div
                              style={{
                                width: 260,
                                maxWidth: "100%",
                                flex: "1 1 240px",
                              }}
                            >
                              <label style={labelStyle}>Stato</label>
                              <select
                                value={noteStatusDraft}
                                onChange={(e) =>
                                  setNoteStatusDraft(e.target.value)
                                }
                                style={{
                                  ...inputStyle,
                                  border: `2px solid ${getStatusDefinition(noteStatusDraft).border}`,
                                  background:
                                    getStatusDefinition(noteStatusDraft)
                                      .background,
                                  color:
                                    getStatusDefinition(noteStatusDraft)
                                      .color,
                                  fontWeight: 900,
                                }}
                              >
                                {statusDefinitions.map((option) => (
                                  <option
                                    key={option.code}
                                    value={option.code}
                                    style={{
                                      background: option.background,
                                      color: option.color,
                                      fontWeight: 800,
                                    }}
                                  >
                                    {option.label}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <button
                              type="button"
                              disabled={busy || !noteStatusDraft}
                              onClick={() => void confirmNoteStatus(false)}
                              style={{
                                ...buttonStyle,
                                minHeight: 40,
                                background: "#16a34a",
                                color: "white",
                                opacity:
                                  busy || !noteStatusDraft ? 0.6 : 1,
                              }}
                            >
                              {selectedCandidate.contactScope === "external"
                                ? "SALVA"
                                : "OK"}
                            </button>

                            {selectedCandidate.contactScope !== "external" && (
                              <button
                                type="button"
                                disabled={busy || !noteStatusDraft}
                                onClick={() => void confirmNoteStatus(true)}
                                style={{
                                  ...buttonStyle,
                                  minHeight: 40,
                                  background: "#2563eb",
                                  color: "white",
                                  opacity:
                                    busy || !noteStatusDraft ? 0.6 : 1,
                                }}
                              >
                                OK E SINCRO HR
                              </button>
                            )}
                          </div>
                        </div>

                        <div>
                          <label style={labelStyle}>Nuova nota</label>
                          <textarea
                            className="recruiting-note-textarea"
                            value={noteText}
                            onChange={(e) => {
                              const value = e.target.value;
                              setNoteText(value);
                              if (value.trim()) {
                                setNoteCalledByMe(true);
                              }
                            }}
                            rows={4}
                            placeholder="Scrivi qui l'esito del contatto..."
                            style={{ ...inputStyle, resize: "vertical" }}
                          />
                        </div>

                        <label
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                            width: "fit-content",
                            fontWeight: 800,
                            cursor: "pointer",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={noteCalledByMe}
                            onChange={(e) => setNoteCalledByMe(e.target.checked)}
                            style={{ width: 18, height: 18 }}
                          />
                          Chiamato da me
                        </label>
                      </div>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns:
                            "repeat(auto-fit,minmax(190px,1fr))",
                          alignItems: "stretch",
                          gap: 8,
                          marginTop: 9,
                        }}
                      >
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void addNote(false)}
                          style={{
                            ...buttonStyle,
                            minHeight: 42,
                            background: "#0f172a",
                            color: "white",
                            opacity: busy ? 0.6 : 1,
                          }}
                        >
                          {selectedCandidate.contactScope === "external"
                            ? "SALVA NOTA"
                            : "AGGIUNGI NOTA"}
                        </button>

                        {selectedCandidate.contactScope !== "external" && (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void addNote(true)}
                              style={{
                                ...buttonStyle,
                                minHeight: 42,
                                background: "#2563eb",
                                color: "white",
                                opacity: busy ? 0.6 : 1,
                              }}
                            >
                              AGGIUNGI NOTA E SU HR
                            </button>

                            <button
                              type="button"
                              disabled={busy || !noteStatusDraft}
                              onClick={() =>
                                void addNoteAndStatusToHr()
                              }
                              style={{
                                ...buttonStyle,
                                minHeight: 42,
                                background: "#7c3aed",
                                color: "white",
                                opacity:
                                  busy || !noteStatusDraft ? 0.6 : 1,
                              }}
                            >
                              AGGIUNGI NOTA E STATO SU HR
                            </button>
                          </>
                        )}
                      </div>

                      <div style={{ marginTop: 16, display: "grid", gap: 8 }}>
                        {selectedNotes.map((note, noteIndex) => {
                          const isEditing = editingNoteId === note.id;

                          return (
                            <div
                              id={
                                noteIndex === 0
                                  ? "recruiting-latest-note"
                                  : undefined
                              }
                              key={note.id}
                              style={{
                                border: "1px solid #e2e8f0",
                                borderRadius: 9,
                                padding: 11,
                              }}
                            >
                              {isEditing ? (
                                <div style={{ display: "grid", gap: 9 }}>
                                  <div
                                    style={{
                                      display: "grid",
                                      gridTemplateColumns:
                                        "minmax(150px,220px) minmax(180px,1fr)",
                                      gap: 10,
                                    }}
                                  >
                                    <div>
                                      <label style={labelStyle}>Data nota</label>
                                      <input
                                        type="date"
                                        value={editingNoteDate}
                                        onChange={(e) =>
                                          setEditingNoteDate(e.target.value)
                                        }
                                        style={inputStyle}
                                      />
                                    </div>

                                    <label
                                      style={{
                                        display: "flex",
                                        alignItems: "center",
                                        gap: 8,
                                        alignSelf: "end",
                                        minHeight: 40,
                                        fontWeight: 800,
                                        cursor: "pointer",
                                      }}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={editingNoteCalledByMe}
                                        onChange={(e) =>
                                          setEditingNoteCalledByMe(
                                            e.target.checked
                                          )
                                        }
                                        style={{ width: 18, height: 18 }}
                                      />
                                      Chiamato da me
                                    </label>
                                  </div>

                                  <div>
                                    <label style={labelStyle}>Nota</label>
                                    <textarea
                                      className="recruiting-note-textarea"
                                      value={editingNoteText}
                                      onChange={(e) =>
                                        setEditingNoteText(e.target.value)
                                      }
                                      rows={4}
                                      style={{
                                        ...inputStyle,
                                        resize: "vertical",
                                      }}
                                    />
                                  </div>

                                  <div
                                    style={{
                                      display: "flex",
                                      gap: 8,
                                      flexWrap: "wrap",
                                    }}
                                  >
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() =>
                                        void saveEditedNote(note)
                                      }
                                      style={{
                                        ...buttonStyle,
                                        background: "#2563eb",
                                        color: "white",
                                        opacity: busy ? 0.6 : 1,
                                      }}
                                    >
                                      Salva modifiche
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={cancelEditNote}
                                      style={{
                                        ...buttonStyle,
                                        background: "#e2e8f0",
                                        color: "#0f172a",
                                      }}
                                    >
                                      Annulla
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <div
                                    style={{
                                      display: "flex",
                                      justifyContent: "space-between",
                                      gap: 8,
                                      alignItems: "center",
                                      flexWrap: "wrap",
                                    }}
                                  >
                                    <div
                                      style={{
                                        display: "flex",
                                        gap: 8,
                                        alignItems: "center",
                                        flexWrap: "wrap",
                                      }}
                                    >
                                      <strong>Ultima nota ({formatDate(note.noteDate)}):</strong><button type="button" aria-label="Riassumi nota con ChatGPT" title="Riassumi nota con ChatGPT" onClick={async e=>{e.stopPropagation();const chatWindow=reserveChatGPTWindow();const prompt="Riassumi questa nota di recruiting in italiano in massimo 3-4 punti molto brevi, per un totale indicativo di 50-70 parole. Elimina dettagli secondari e ripetizioni. Mantieni solo interesse del candidato, criticità principali, accordi e prossima azione, se presenti. Non inventare informazioni e non aggiungere introduzioni.\n\n"+note.noteText;const copied=await copyPlainText(prompt);if(!copied){chatWindow?.close();setMessage("Impossibile copiare la nota.");return;}setMessage("Richiesta copiata: incollala in ChatGPT e inviala.");navigateChatGPT(prompt,"6b0eb994-59c8-83ed-a1c4-d6f77e66e7f5",chatWindow);}} style={{border:"1px solid #a7f3d0",background:"#ecfdf5",color:"#047857",borderRadius:8,padding:"6px 10px",fontSize:12,fontWeight:700,cursor:"pointer"}}><svg aria-hidden="true" width="24" height="24" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round">{[0,60,120,180,240,300].map(angle=><path key={angle} transform={`rotate(${angle} 24 24)`} d="M24 7 C14 1 5 10 9 20 L24 29 L33 24 L33 14 L24 9 L15 14 L15 24"/>)}</svg></button>{noteSummaryButton(note)}
                                    </div>

                                    <div
                                      style={{
                                        display: "flex",
                                        gap: 10,
                                        alignItems: "center",
                                      }}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => startEditNote(note)}
                                        style={{
                                          border: 0,
                                          background: "transparent",
                                          color: "#2563eb",
                                          fontWeight: 900,
                                          cursor: "pointer",
                                        }}
                                      >
                                        Modifica
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void deleteNote(note)}
                                        style={{
                                          border: 0,
                                          background: "transparent",
                                          color: "#b91c1c",
                                          fontWeight: 800,
                                          cursor: "pointer",
                                        }}
                                      >
                                        Elimina
                                      </button>
                                    </div>
                                  </div>
                                  <div
                                    style={{
                                      marginTop: 6,
                                      whiteSpace: "pre-wrap",
                                    }}
                                  >
                                    {note.noteText}
                                  </div>
                                </>
                              )}
                            </div>
                          );
                        })}
                        {!selectedNotes.length && <div style={{ color: "#64748b" }}>Nessuna nota inserita.</div>}

                        {selectedNotes.length > 0 && (
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "center",
                              paddingTop: 4,
                            }}
                          >
                            <button
                              type="button"
                              title="Torna all'inizio della Scheda contatto"
                              aria-label="Torna all'inizio della Scheda contatto"
                              onClick={() =>
                                document
                                  .getElementById("recruiting-contact-detail")
                                  ?.scrollIntoView({
                                    behavior: "smooth",
                                    block: "start",
                                  })
                              }
                              style={{
                                ...buttonStyle,
                                width: 42,
                                height: 42,
                                borderRadius: 999,
                                padding: 0,
                                background: "#e2e8f0",
                                color: "#0f172a",
                                fontSize: 22,
                                lineHeight: 1,
                              }}
                            >
                              ↑
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ ...cardStyle, borderColor: "#fed7aa", background: "#fff7ed" }}>
                      <h3 style={{ marginTop: 0 }}>Programma attività</h3>
                      <div style={{ color: "#9a3412", fontSize: 13, marginBottom: 11 }}>
                        La chiamata o l'appuntamento verrà inserito nel CALENDARIO.
                      </div>

                      <div style={{ marginBottom: 9 }}>
                        <label style={labelStyle}>Contatto</label>
                        <select
                          value={activityCandidateId || selectedCandidate.id}
                          onChange={(e) =>
                            setActivityCandidateId(e.target.value)
                          }
                          style={inputStyle}
                        >
                          {alphabeticalCandidates.map((candidate) => (
                            <option key={candidate.id} value={candidate.id}>
                              {candidate.fullName}
                            </option>
                          ))}
                        </select>
                        <div
                          style={{
                            marginTop: 5,
                            color: "#64748b",
                            fontSize: 11,
                          }}
                        >
                          Il nominativo scelto sarà collegato all'attività e potrà essere aperto dal CALENDARIO con il tasto SCHEDA.
                        </div>
                      </div>

                      <div>
                        <label style={labelStyle}>Tipo</label>
                        <select value={activityType} onChange={(e) => setActivityType(e.target.value as EventType)} style={inputStyle}>
                          {Object.entries(EVENT_LABELS).map(([value, label]) => (
                            <option key={value} value={value}>{label}</option>
                          ))}
                        </select>
                      </div>

                      {activityType === "ALTRO" && (
                        <div style={{ marginTop: 9 }}>
                          <label style={labelStyle}>Specifica attività</label>
                          <input value={activityCustom} onChange={(e) => setActivityCustom(e.target.value)} style={inputStyle} />
                        </div>
                      )}

                      <div style={{ display: "grid", gridTemplateColumns: "1fr 120px", gap: 8, marginTop: 9 }}>
                        <div>
                          <label style={labelStyle}>Data</label>
                          <input type="date" value={activityDate} onChange={(e) => setActivityDate(e.target.value)} style={inputStyle} />
                        </div>
                        <div>
                          <label style={labelStyle}>Ora</label>
                          <input type="time" value={activityTime} onChange={(e) => setActivityTime(e.target.value)} style={inputStyle} />
                        </div>
                      </div>

                      <div style={{ marginTop: 10, padding: 10, border: "1px solid #fdba74", borderRadius: 10, background: "#fff7ed" }}>
                        {pushStatus === "enabled" ? (
                          <div style={{ fontWeight: 800, color: "#0f766e" }}>✓ NOTIFICHE ATTIVE</div>
                        ) : pushStatus === "unsupported" ? (
                          <div style={{ fontWeight: 700, color: "#9a3412" }}>Notifiche non disponibili in questo APK</div>
                        ) : (
                          <button type="button" disabled={pushStatus === "busy"} onClick={() => void enableCalendarPush()}
                            style={{ ...buttonStyle, background: "#0f766e", color: "white" }}>
                            {pushStatus === "busy" ? "ATTIVAZIONE..." : "🔔 ATTIVA NOTIFICHE PUSH ANDROID"}
                          </button>
                        )}
                        <div style={{ fontSize: 12, marginTop: 6 }}>
                          {pushMessage || "Attiva una volta per ricevere avvisi anche con la webapp chiusa."}
                        </div>
                      </div>

                      <div style={{ marginTop: 10 }}>
                        <label style={labelStyle}>Avvisami prima dell'evento</label>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <button type="button" aria-label="Riduci anticipo di 15 minuti"
                            onClick={() => setActivityReminderMinutes(v => Math.max(0, v - 15))}
                            style={{ ...buttonStyle, minWidth: 38, background: "#ffedd5", color: "#9a3412" }}>−</button>
                          <strong style={{ minWidth: 105, textAlign: "center" }}>{activityReminderMinutes >= 60
                            ? Math.floor(activityReminderMinutes / 60) + " h " + (activityReminderMinutes % 60 ? activityReminderMinutes % 60 + " min" : "")
                            : activityReminderMinutes + " minuti"}</strong>
                          <button type="button" aria-label="Aumenta anticipo di 15 minuti"
                            onClick={() => setActivityReminderMinutes(v => Math.min(1440, v + 15))}
                            style={{ ...buttonStyle, minWidth: 38, background: "#ffedd5", color: "#9a3412" }}>+</button>
                        </div>
                      </div>

                      <div style={{ marginTop: 9 }}>
                        <label style={labelStyle}>Note attività</label>
                        <textarea value={activityNotes} onChange={(e) => setActivityNotes(e.target.value)} rows={3} style={{ ...inputStyle, resize: "vertical" }} />
                      </div>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void addActivityFromContact()}
                        style={{ ...buttonStyle, marginTop: 10, background: "#f97316", color: "white" }}
                      >
                        Inserisci nel calendario
                      </button>

                      {selectedFutureEvents.length > 0 && (
                        <div style={{ marginTop: 14 }}>
                          <div style={{ fontSize: 12, fontWeight: 900, color: "#9a3412", marginBottom: 6 }}>PROSSIME ATTIVITÀ</div>
                          {selectedFutureEvents.slice(0, 4).map((event) => (
                            <div key={event.id} style={{ padding: "7px 0", borderTop: "1px solid #fed7aa", fontSize: 13 }}>
                              <strong>{formatDate(event.eventDate)}</strong>
                              {event.eventTime && <> · {formatTime(event.eventTime)}</>}
                              <div>{eventDisplayLabel(event)}</div>
                              <div
                                style={{
                                  display: "flex",
                                  gap: 6,
                                  flexWrap: "wrap",
                                  marginTop: 6,
                                }}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    openEventModal(event, "edit")
                                  }
                                  style={{
                                    ...buttonStyle,
                                    padding: "5px 8px",
                                    background: "#fff",
                                    color: "#c2410c",
                                    border: "1px solid #fdba74",
                                    fontSize: 10,
                                  }}
                                >
                                  MODIFICA
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void toggleEventCompleted(event)
                                  }
                                  style={{
                                    ...buttonStyle,
                                    padding: "5px 8px",
                                    background: "#16a34a",
                                    color: "#fff",
                                    border: "1px solid #16a34a",
                                    fontSize: 10,
                                    opacity: busy ? 0.6 : 1,
                                  }}
                                >
                                  FATTO
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void deleteEvent(event)
                                  }
                                  style={{
                                    ...buttonStyle,
                                    padding: "5px 8px",
                                    background: "#fff",
                                    color: "#b91c1c",
                                    border: "1px solid #ef4444",
                                    fontSize: 10,
                                    opacity: busy ? 0.6 : 1,
                                  }}
                                >
                                  ELIMINA
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </>
      )}

      {section === "todos" && (
        <RecruitingTodos ctx={ctx} visible={section === "todos"} draft={todoDraft}
          onDraftConsumed={() => setTodoDraft(null)}
          onOpenLinkedContact={(kind,id)=>{
            if(kind!=="candidate")return;
            const candidate=allCandidates.find(c=>String(c.id)===String(id));
            if(!candidate)return;
            const scope=candidate.contactScope==="external"?"external":"internal";
            try{window.localStorage.setItem("recruiting_selected_candidate_"+scope,String(id));}catch{}
            if(onOpenContact){onOpenContact(scope,String(id));return;}
            setSelectedCandidateId(String(id));
            setSection(scope==="external"?"external_contacts":"contacts");
            window.setTimeout(()=>document.getElementById("recruiting-contact-detail")?.scrollIntoView({behavior:"smooth",block:"start"}),120);
          }}
          contacts={[
            ...allCandidates.map(c => ({ id: c.id, name: c.fullName, kind: "candidate" as const })),
            ...activeAgents.map(a => ({ id: a.id, name: [a.firstName,a.lastName].filter(Boolean).join(" "), kind: "agent" as const }))
          ]} />
      )}

      {section === "calendar" && (
        <>
          <div style={{ display: "flex", justifyContent: "flex-start", marginBottom: 8 }}>
            <button type="button" title="Apri Cose da fare" onClick={() => setSection("todos")}
              style={{ ...buttonStyle, background: "#fef3c7", color: "#92400e", border: "1px solid #f59e0b" }}>
              ☑ COSE DA FARE
            </button>
            <button type="button" style={{...buttonStyle,marginLeft:8,background:"#166534",color:"white"}} onClick={()=>void openManual()}>+ NUOVO EVENTO</button>
            {manualOpen&&<div role="dialog" aria-modal="true" aria-label="Nuovo evento" style={{position:"fixed",inset:0,zIndex:9999,background:"#0f172a88",display:"grid",placeItems:"center",padding:12}}><form className="manual-event-form" onSubmit={e=>{e.preventDefault();void saveManual();}} style={{background:"white",borderRadius:22,padding:24,width:"min(560px,100%)",maxHeight:"92vh",overflowY:"auto",display:"grid",gap:14,boxShadow:"0 24px 80px #0f172a55",boxSizing:"border-box"}}><style>{`
.manual-event-form label{display:grid;gap:6px;font-size:13px;font-weight:650;color:#334155;min-width:0}
.manual-event-form input:not([type=checkbox]),.manual-event-form select,.manual-event-form textarea,.manual-event-form summary{font:inherit!important;font-weight:400!important;min-height:42px;border:1px solid #cbd5e1!important;border-radius:10px!important;padding:10px 12px!important;background:#f8fafc!important;color:#0f172a!important;width:100%!important;box-sizing:border-box!important;outline:none}
.manual-event-form input:focus,.manual-event-form select:focus,.manual-event-form textarea:focus,.manual-event-form summary:focus-visible{border-color:#2563eb!important;box-shadow:0 0 0 3px #dbeafe}
.manual-event-form .event-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.manual-event-form .event-action{border:0;border-radius:11px;padding:12px 18px;font-size:13px;font-weight:800;cursor:pointer;transition:filter .15s}
.manual-event-form .event-action:hover:not(:disabled){filter:brightness(.94)}
.manual-event-form .event-action:disabled{opacity:.5;cursor:not-allowed}
@media(max-width:380px){.manual-event-form .event-pair{grid-template-columns:1fr}}
`}</style><div style={{display:"flex",alignItems:"center",gap:12,borderBottom:"1px solid #e2e8f0",paddingBottom:14}}><span style={{background:"#dbeafe",color:"#1d4ed8",borderRadius:12,width:46,height:46,display:"grid",placeItems:"center",fontSize:24}}>▦</span><div style={{flex:1}}><h2 style={{margin:0,fontSize:21,color:"#0f172a"}}>{manualEditing?"Modifica evento":"Nuovo evento"}</h2><div style={{fontSize:12,color:"#64748b",marginTop:4}}>Google Calendar · Recruiting</div></div><button type="button" aria-label="Chiudi" disabled={manualBusy} onClick={()=>setManualOpen(false)} style={{border:0,borderRadius:10,background:"#f1f5f9",color:"#475569",fontSize:22,width:34,height:34,cursor:"pointer"}}>×</button></div>
            <label>Titolo evento<input placeholder="Es. Videocall con agente" required maxLength={500} style={{width:"100%",padding:9,boxSizing:"border-box"}} value={manual.summary} onChange={e=>setManual(p=>({...p,summary:e.target.value}))}/></label>
            <label>Sottocalendario Google<select required style={{width:"100%",padding:9}} value={manual.calendar_id} onChange={e=>setManual(p=>({...p,calendar_id:e.target.value}))}><option value="">SELEZIONA SOTTOCALENDARIO</option>{manualCalendars.map(c=><option key={c.id} value={c.id}>{c.name}{c.primary?" (principale)":""}</option>)}</select></label>
            {<div style={{display:"grid",gap:4}}><span style={{fontSize:13,fontWeight:650,color:"#334155"}}>Associa agente Recruiting <span style={{fontWeight:400,color:"#64748b"}}>(facoltativo)</span></span><details style={{position:"relative",width:"100%"}} onToggle={e=>{if(e.currentTarget.open)e.currentTarget.querySelector("input")?.focus();else setManualCandidateSearch("");}}><summary style={{...inputStyle,listStyle:"none",cursor:"pointer",display:"flex",justifyContent:"space-between",alignItems:"center",boxSizing:"border-box",width:"100%"}}><span>{alphabeticalAllCandidates.find(c=>c.id===manualCandidate)?.fullName||"NESSUNA ASSOCIAZIONE"}</span><span aria-hidden="true">▾</span></summary><div style={{position:"absolute",top:"100%",left:0,right:0,zIndex:100,background:"white",border:"1px solid #cbd5e1",borderRadius:8,padding:8,boxShadow:"0 8px 24px #0f172a26"}}><input aria-label="Cerca nominativo" placeholder="Cerca nominativo..." value={manualCandidateSearch} onChange={e=>setManualCandidateSearch(e.target.value)} style={{...inputStyle,width:"100%",boxSizing:"border-box"}}/><div style={{maxHeight:220,overflowY:"auto",marginTop:6}}>{[{id:"",fullName:"NESSUNA ASSOCIAZIONE"},...alphabeticalAllCandidates.filter(c=>c.fullName.toLocaleLowerCase("it").includes(manualCandidateSearch.trim().toLocaleLowerCase("it")))].map(c=><button key={c.id} type="button" onClick={e=>{setManualCandidate(c.id);setManualCandidateSearch("");const d=e.currentTarget.closest("details");if(d)d.open=false;}} style={{display:"block",width:"100%",textAlign:"left",padding:"9px 8px",border:0,borderRadius:4,background:manualCandidate===c.id?"#dbeafe":"white",color:"#0f172a",cursor:"pointer"}}>{c.fullName}</button>)}</div></div></details></div>}<div className="event-pair"><label>Data inizio<input required type="date" value={manual.date} onChange={e=>setManual(p=>({...p,date:e.target.value,end_date:e.target.value>p.end_date?e.target.value:p.end_date}))}/></label>
            <label>Data fine<input required type="date" min={manual.date} value={manual.end_date} onChange={e=>setManual(p=>({...p,end_date:e.target.value}))}/></label>
            </div><label style={{display:"flex",alignItems:"center",gap:9,background:"#f1f5f9",borderRadius:10,padding:"10px 12px"}}><input style={{accentColor:"#2563eb",width:17,height:17}} type="checkbox" checked={manual.all_day} onChange={e=>setManual(p=>({...p,all_day:e.target.checked}))}/> Tutta la giornata</label>
            {!manual.all_day&&<div className="event-pair"><label>Ora inizio <input required type="time" value={manual.start_time} onChange={e=>{const time=e.target.value;setManual(p=>{if(!time||!p.date)return {...p,start_time:time};const [h,m]=time.split(":").map(Number);const total=h*60+m+10;const next=new Date(p.date+"T12:00:00");if(total>=1440)next.setDate(next.getDate()+1);const endDate=next.getFullYear()+"-"+String(next.getMonth()+1).padStart(2,"0")+"-"+String(next.getDate()).padStart(2,"0");return {...p,start_time:time,end_time:String(Math.floor(total%1440/60)).padStart(2,"0")+":"+String(total%60).padStart(2,"0"),end_date:endDate};});}}/></label><label>Ora fine <input required type="time" value={manual.end_time} onChange={e=>setManual(p=>({...p,end_time:e.target.value}))}/></label></div>}
            <label>Luogo<input placeholder="Indirizzo o luogo dell’appuntamento" style={{width:"100%",padding:9,boxSizing:"border-box"}} value={manual.location} onChange={e=>setManual(p=>({...p,location:e.target.value}))}/></label>
            <label>Descrizione<textarea placeholder="Aggiungi dettagli o note..." style={{width:"100%",padding:9,boxSizing:"border-box"}} rows={3} value={manual.description} onChange={e=>setManual(p=>({...p,description:e.target.value}))}/></label>
            {manualError&&<p role="alert" style={{color:"#b91c1c"}}>{manualError}</p>}<div style={{display:"flex",gap:10,justifyContent:"flex-end",borderTop:"1px solid #e2e8f0",paddingTop:14}}><button className="event-action" type="submit" disabled={manualBusy||!manual.calendar_id||!!(manualEditing&&!manualCalendars.some(c=>c.id===manualEditing.calendar_id))} style={{background:"#166534",color:"white",flex:1,boxShadow:"0 3px 8px #16653433"}}>{manualBusy?"ATTENDI...":manualEditing?"✓ Salva modifiche":"✓ Salva evento"}</button><button className="event-action" type="button" disabled={manualBusy} style={{background:"#f1f5f9",color:"#334155",border:"1px solid #cbd5e1"}} onClick={()=>setManualOpen(false)}>Annulla</button></div></form></div>}

          </div>
          <div
            style={{
              ...cardStyle,
              borderColor: googleCalendarNeedsReconnect
                ? "#facc15"
                : googleCalendarConnected
                ? "#86efac"
                : "#bfdbfe",
              background: googleCalendarNeedsReconnect
                ? "#fefce8"
                : googleCalendarConnected
                ? "#f0fdf4"
                : "#eff6ff",
            }}
          >
            <button
              type="button"
              className="recruiting-collapsible-title"
              onClick={() =>
                setGooglePanelOpen((current) => !current)
              }
              aria-expanded={googlePanelOpen}
            >
              <span>Google Calendar</span>
              <span
                className="recruiting-collapsible-symbol"
                aria-hidden="true"
              >
                {googlePanelOpen ? "−" : "+"}
              </span>
            </button>

            <div
              style={{
                display: googlePanelOpen ? "flex" : "none",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                flexWrap: "wrap",
                marginTop: googlePanelOpen ? 10 : 0,
              }}
            >
              <div style={{ flex: "1 1 420px" }}>
                <div
                  style={{
                    marginTop: 5,
                    color: googleCalendarNeedsReconnect
                      ? "#a16207"
                      : googleCalendarConnected
                      ? "#166534"
                      : "#1e40af",
                    fontSize: 13,
                    fontWeight: 800,
                  }}
                >
                  {googleCalendarNeedsReconnect
                    ? "⚠ RICOLLEGA GOOGLE UNA VOLTA per autorizzare anche l'invio delle notifiche email orarie della Sala d'attesa."
                    : googleCalendarConnected
                    ? "● COLLEGATO · calendario HR e autorizzazioni Google attive."
                    : googleCalendarConfigured
                    ? "○ NON COLLEGATO"
                    : "Configurazione Google Calendar non disponibile."}
                </div>

                {(googleCalendarConnected ||
                  googleCalendarNeedsReconnect) && (
                  <div
                    style={{
                      display: "flex",
                      gap: 7,
                      flexWrap: "wrap",
                      marginTop: 9,
                    }}
                  >
                    {[
                      ["CHIAMARE HR", "#2563eb"],
                      ["APPUNTAMENTO IN ZONA HR", "#f97316"],
                      ["APPUNTAMENTO IN SEDE HR", "#7c3aed"],
                      ["VIDEOCALL HR", "#16a34a"],
                      ["ALTRO HR", "#64748b"],
                      ["CRM +ENERGIA", "#ea580c"],
                    ].map(([label, color]) => (
                      <span
                        key={label}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 5,
                          padding: "4px 7px",
                          borderRadius: 999,
                          background: "white",
                          border: `1px solid ${color}`,
                          color,
                          fontSize: 10,
                          fontWeight: 900,
                        }}
                      >
                        <span
                          style={{
                            width: 9,
                            height: 9,
                            borderRadius: 999,
                            background: color,
                            display: "inline-block",
                          }}
                        />
                        {label}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div
                style={{
                  display: "flex",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                {(!googleCalendarConnected ||
                  googleCalendarNeedsReconnect) ? (
                  <button
                    type="button"
                    disabled={
                      googleCalendarBusy ||
                      !googleCalendarConfigured
                    }
                    onClick={() => void connectGoogleCalendar()}
                    style={{
                      ...buttonStyle,
                      background: "#2563eb",
                      color: "white",
                      opacity:
                        googleCalendarBusy ||
                        !googleCalendarConfigured
                          ? 0.6
                          : 1,
                    }}
                  >
                    {googleCalendarBusy
                      ? "COLLEGAMENTO..."
                      : googleCalendarNeedsReconnect
                      ? "RICOLLEGA GOOGLE"
                      : "COLLEGA GOOGLE CALENDAR"}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={googleCalendarBusy}
                    onClick={() => void disconnectGoogle()}
                    style={{
                      ...buttonStyle,
                      background: "white",
                      color: "#b91c1c",
                      border: "1px solid #fecaca",
                    }}
                  >
                    DISCONNETTI
                  </button>
                )}
              </div>
            </div>

            {googleCalendarConnected && (
              <div
                className="calendar-filter-actions"
                style={{
                  marginTop: 14,
                  paddingTop: 14,
                  borderTop: "1px solid #bbf7d0",
                }}
              >
                <button
                  type="button"
                  className="calendar-full-button"
                  disabled={googleCalendarBusy}
                  onClick={() => {
                    setGoogleExternalError("");

                    if (!showFullGoogleCalendar) {
                      // "Calendario completo" seleziona esplicitamente tutte
                      // le origini. Nessun pulsante attivo = nessun evento.
                      setCalendarOriginFilters([
                        "APP",
                        "CRM",
                        "EXTERNAL",
                        "GOOGLE",
                      ]);
                      setCalendarCandidateFilter("");
                      setCalendarTypeFilter("");
                      setShowFullGoogleCalendar(true);
                    } else {
                      // Uscendo dal completo si torna alla vista predefinita.
                      setCalendarOriginFilters(["APP", "CRM"]);
                      setShowFullGoogleCalendar(false);
                    }
                  }}
                  style={{
                    ...buttonStyle,
                    background: showFullGoogleCalendar
                      ? "#2563eb"
                      : "white",
                    color: showFullGoogleCalendar
                      ? "white"
                      : "#1d4ed8",
                    border: "1px solid #93c5fd",
                  }}
                >
                  {googleExternalLoading &&
                  showFullGoogleCalendar
                    ? "CARICO CALENDARIO..."
                    : showFullGoogleCalendar
                    ? "NASCONDI CALENDARIO COMPLETO"
                    : "MOSTRA CALENDARIO COMPLETO"}
                </button>

                <div className="calendar-origin-grid">
                  {[
                    {
                      key: "APP" as const,
                      label: "APP HR",
                      activeBackground: "#2563eb",
                      activeColor: "#ffffff",
                      border: "#93c5fd",
                      inactiveColor: "#1d4ed8",
                    },
                    {
                      key: "CRM" as const,
                      label: "CRM",
                      activeBackground: "#ea580c",
                      activeColor: "#ffffff",
                      border: "#fdba74",
                      inactiveColor: "#c2410c",
                    },
                    {
                      key: "EXTERNAL" as const,
                      label: "CONTATTI ESTERNI",
                      activeBackground: "#7c3aed",
                      activeColor: "#ffffff",
                      border: "#c4b5fd",
                      inactiveColor: "#6d28d9",
                    },
                    {
                      key: "GOOGLE" as const,
                      label: "CALENDARIO GOOGLE",
                      activeBackground: "#0f766e",
                      activeColor: "#ffffff",
                      border: "#5eead4",
                      inactiveColor: "#0f766e",
                    },
                  ].map((origin) => {
                    const active =
                      calendarOriginFilters.includes(origin.key);

                    return (
                      <button
                        key={origin.key}
                        type="button"
                        className="calendar-origin-button"
                        disabled={googleCalendarBusy}
                        onClick={() => {
                          const isCurrentlyActive =
                            calendarOriginFilters.includes(
                              origin.key
                            );

                          // Ogni pulsante è un vero interruttore indipendente:
                          // se è spento, quella sorgente sparisce dal calendario.
                          setCalendarOriginFilters((current) =>
                            isCurrentlyActive
                              ? current.filter(
                                  (item) => item !== origin.key
                                )
                              : [...current, origin.key]
                          );

                          // Qualsiasi intervento manuale sui pulsanti esce
                          // dalla modalità "Calendario completo".
                          setShowFullGoogleCalendar(false);

                          // Questi filtri non si applicano a CRM/Google:
                          // quando li si accende, li azzeriamo per evitare
                          // che la sorgente sembri vuota.
                          if (
                            !isCurrentlyActive &&
                            (origin.key === "CRM" ||
                              origin.key === "GOOGLE")
                          ) {
                            setCalendarCandidateFilter("");
                            setCalendarTypeFilter("");
                          }

                          if (
                            origin.key === "GOOGLE" &&
                            !isCurrentlyActive
                          ) {
                            setGoogleExternalError("");
                          }
                        }}
                        style={{
                          ...buttonStyle,
                          background: active
                            ? origin.activeBackground
                            : "white",
                          color: active
                            ? origin.activeColor
                            : origin.inactiveColor,
                          border: `1px solid ${origin.border}`,
                          boxShadow: active
                            ? "0 1px 3px rgba(15,23,42,.15)"
                            : "none",
                        }}
                      >
                        {origin.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  className="calendar-action-button"
                  disabled={googleCalendarBusy}
                  onClick={() => void syncAllGoogle()}
                  style={{
                    ...buttonStyle,
                    background: "#16a34a",
                    color: "white",
                    opacity: googleCalendarBusy ? 0.6 : 1,
                  }}
                >
                  {googleCalendarBusy
                    ? "SINCRONIZZAZIONE..."
                    : "↻ SINCRONIZZA ORA"}
                </button>

                <button
                  type="button"
                  className="calendar-action-button"
                  onClick={resetCalendarFilters}
                  style={{
                    ...buttonStyle,
                    background: "#dc2626",
                    color: "#ffffff",
                    border: "1px solid #b91c1c",
                    fontWeight: 900,
                  }}
                >
                  AZZERA FILTRI
                </button>
              </div>
            )}

            {showFullGoogleCalendar && (
              <div
                style={{
                  marginTop: 10,
                  padding: "8px 10px",
                  borderRadius: 8,
                  background: googleExternalError
                    ? "#fef2f2"
                    : "#eff6ff",
                  color: googleExternalError
                    ? "#b91c1c"
                    : "#1d4ed8",
                  fontSize: 12,
                  fontWeight: 800,
                }}
              >
                {googleExternalError
                  ? `Errore calendario completo: ${googleExternalError}`
                  : googleExternalLoading
                  ? "Caricamento degli eventi Google..."
                  : calendarOriginFilters.length === 1 &&
                    calendarOriginFilters.includes("GOOGLE")
                  ? `Filtro CALENDARIO GOOGLE attivo · ${googleExternalEvents.length} impegni Google extra disponibili.`
                  : `Calendario completo attivo · ${googleExternalEvents.length} eventi Google esterni disponibili.`}
              </div>
            )}
          </div>

          <div style={cardStyle}>
            <button
              type="button"
              className="recruiting-collapsible-title"
              onClick={() =>
                setNewActivityPanelOpen((current) => !current)
              }
              aria-expanded={newActivityPanelOpen}
            >
              <span>Nuova attività</span>
              <span
                className="recruiting-collapsible-symbol"
                aria-hidden="true"
              >
                {newActivityPanelOpen ? "−" : "+"}
              </span>
            </button>
            <div
              style={{
                display: newActivityPanelOpen ? "grid" : "none",
                gridTemplateColumns:
                  "repeat(auto-fit,minmax(180px,1fr))",
                gap: 10,
                alignItems: "end",
                marginTop: newActivityPanelOpen ? 12 : 0,
              }}
            >
              <div>
                <label style={labelStyle}>Contatto</label>
                <select value={calendarCandidateId} onChange={(e) => setCalendarCandidateId(e.target.value)} style={inputStyle}>
                  <option value="">Senza contatto</option>
                  {alphabeticalCandidates.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label style={labelStyle}>Tipo</label>
                <select value={calendarType} onChange={(e) => setCalendarType(e.target.value as EventType)} style={inputStyle}>
                  {Object.entries(EVENT_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
              {calendarType === "ALTRO" && (
                <div>
                  <label style={labelStyle}>Specifica</label>
                  <input value={calendarCustom} onChange={(e) => setCalendarCustom(e.target.value)} style={inputStyle} />
                </div>
              )}
              <div>
                <label style={labelStyle}>Data</label>
                <input type="date" value={calendarDate} onChange={(e) => setCalendarDate(e.target.value)} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Ora</label>
                <input type="time" value={calendarTime} onChange={(e) => setCalendarTime(e.target.value)} style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Note</label>
                <input value={calendarNotes} onChange={(e) => setCalendarNotes(e.target.value)} style={inputStyle} />
              </div>
              <div>
                <button
                  type="button"
                  onClick={() => void addActivityFromCalendar()}
                  style={{ ...buttonStyle, background: "#f97316", color: "white", width: "100%" }}
                >
                  Aggiungi
                </button>
              </div>
            </div>
          </div>

          <div style={cardStyle}>
            <div
              style={{
                display: "grid",
                gridTemplateColumns:
                  "repeat(auto-fit,minmax(210px,1fr))",
                gap: 10,
                marginBottom: 14,
              }}
            >
              <div>
                <label style={labelStyle}>Ricerca libera</label>
                <input
                  type="search"
                  value={calendarSearchFilter}
                  onChange={(e) =>
                    setCalendarSearchFilter(e.target.value)
                  }
                  placeholder="Cerca nome, attività o note..."
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={labelStyle}>Nominativo associato</label>
                <select
                  value={calendarCandidateFilter}
                  onChange={(e) =>
                    setCalendarCandidateFilter(e.target.value)
                  }
                  style={inputStyle}
                >
                  <option value="">TUTTI I NOMINATIVI</option>
                  {calendarAssociatedCandidates.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.fullName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label style={labelStyle}>Tipologia attività</label>
                <select
                  value={calendarTypeFilter}
                  onChange={(e) =>
                    setCalendarTypeFilter(
                      e.target.value as "" | EventType
                    )
                  }
                  style={inputStyle}
                >
                  <option value="">TUTTE LE ATTIVITÀ</option>
                  {Object.entries(EVENT_LABELS).map(
                    ([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    )
                  )}
                </select>
              </div>

            </div>

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <button type="button" onClick={() => changeCalendarMonth(-1)} style={{ ...buttonStyle, background: "#e2e8f0" }}>← Mese precedente</button>

              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <input
                  type="month"
                  value={calendarMonth}
                  onChange={(e) => setCalendarMonth(e.target.value)}
                  style={{ ...inputStyle, width: 190, fontWeight: 900 }}
                />
              </div>

              <button type="button" onClick={() => changeCalendarMonth(1)} style={{ ...buttonStyle, background: "#e2e8f0" }}>Mese successivo →</button>
            </div>

            <div className="recruiting-month-grid" style={{ display: "grid", gridTemplateColumns: "repeat(7,minmax(120px,1fr))", gap: 1, background: "#cbd5e1", marginTop: 14, border: "1px solid #cbd5e1", overflowX: "auto" }}>
              <style>{`
                @media (max-width: 900px) {
                  .recruiting-month-grid { grid-template-columns: repeat(7, minmax(210px, 1fr)) !important; width:100%; max-width:100%; min-width:0; box-sizing:border-box; overscroll-behavior-x:contain; }
                  .recruiting-month-grid > div { min-width:0; box-sizing:border-box; overflow:hidden; overflow-wrap:anywhere; }
                  .recruiting-month-grid [role="button"] { min-width:0; max-width:100%; box-sizing:border-box; overflow-wrap:anywhere; }
                  .recruiting-month-grid [role="button"] > div { min-width:0; flex-wrap:wrap; }
                  .recruiting-month-grid button { min-width:0 !important; max-width:100%; white-space:normal !important; overflow-wrap:anywhere; }
                }
              `}</style>
              {["LUN", "MAR", "MER", "GIO", "VEN", "SAB", "DOM"].map((day) => (
                <div key={day} style={{ background: "#f8fafc", padding: 8, textAlign: "center", fontWeight: 900, fontSize: 12 }}>{day}</div>
              ))}

              {calendarCells.map((cell) => {
                const calendarSearchNeedle =
                  normalizeFilterValue(calendarSearchFilter);

                const internalOriginsRequested =
                  calendarOriginFilters.includes("APP") ||
                  calendarOriginFilters.includes("EXTERNAL");

                const dayEvents = internalOriginsRequested
                  ? events
                      .filter((event) => {
                        if (event.eventDate !== cell.dateKey) return false;

                        const eventOrigin =
                          recruitingEventOrigin(event);

                        if (
                          calendarOriginFilters.length > 0 &&
                          !calendarOriginFilters.includes(eventOrigin)
                        ) {
                          return false;
                        }

                        if (
                          calendarCandidateFilter &&
                          event.candidateId !==
                            calendarCandidateFilter
                        ) {
                          return false;
                        }

                        if (
                          calendarTypeFilter &&
                          event.eventType !== calendarTypeFilter
                        ) {
                          return false;
                        }

                        if (calendarSearchNeedle) {
                          const searchableText =
                            normalizeFilterValue(
                              [
                                candidateName(event.candidateId),
                                eventDisplayLabel(event),
                                event.customType,
                                event.notes,
                              ]
                                .filter(Boolean)
                                .join(" ")
                            );

                          if (
                            !searchableText.includes(
                              calendarSearchNeedle
                            )
                          ) {
                            return false;
                          }
                        }

                        return true;
                      })
                      .sort((a, b) =>
                        (a.eventTime || "").localeCompare(
                          b.eventTime || ""
                        )
                      )
                  : [];

                const dayGoogleEvents =
                  calendarOriginFilters.includes("GOOGLE") &&
                  !calendarCandidateFilter &&
                  !calendarTypeFilter
                    ? googleExternalEvents
                        .filter((event) => {
                          const sourceKey =
                            `${event.calendar_id}|${event.id}`;
                          if (
                            importedGoogleEventKeys.has(sourceKey)
                          ) {
                            return false;
                          }

                          if (
                            !event.date_keys.includes(cell.dateKey)
                          ) {
                            return false;
                          }

                          if (calendarSearchNeedle) {
                            const searchableText =
                              normalizeFilterValue(
                                [
                                  event.summary,
                                  event.description,
                                  event.location,
                                  event.calendar_name,
                                ]
                                  .filter(Boolean)
                                  .join(" ")
                              );

                            if (
                              !searchableText.includes(
                                calendarSearchNeedle
                              )
                            ) {
                              return false;
                            }
                          }

                          return true;
                        })
                        .sort((a, b) =>
                          (a.start_time || "").localeCompare(
                            b.start_time || ""
                          )
                        )
                    : [];

                const dayCrmEvents =
                  !calendarCandidateFilter &&
                  !calendarTypeFilter &&
                  calendarOriginFilters.includes("CRM")
                    ? crmCalendarEvents.filter((event) => {
                        if (event.startDate !== cell.dateKey) {
                          return false;
                        }

                        if (calendarSearchNeedle) {
                          const searchableText =
                            normalizeFilterValue(
                              [
                                event.clientName,
                                event.title,
                                event.notes,
                                event.assignedTo,
                                event.causeCode,
                                "CRM +ENERGIA",
                              ]
                                .filter(Boolean)
                                .join(" ")
                            );

                          if (
                            !searchableText.includes(
                              calendarSearchNeedle
                            )
                          ) {
                            return false;
                          }
                        }

                        return true;
                      })
                    : [];

                const dayCalendarItems = [
                  ...dayEvents.map((event) => ({
                    kind: "internal" as const,
                    event,
                    sortTime: event.eventTime || "",
                  })),
                  ...dayGoogleEvents.map((event) => ({
                    kind: "google" as const,
                    event,
                    sortTime:
                      event.all_day || !event.start_time
                        ? ""
                        : event.start_time,
                  })),
                  ...dayCrmEvents.map((event) => ({
                    kind: "crm" as const,
                    event,
                    sortTime: event.startTime || "",
                  })),
                ].sort((a, b) => {
                  const aNoTime = !a.sortTime;
                  const bNoTime = !b.sortTime;

                  if (aNoTime !== bNoTime) {
                    return aNoTime ? -1 : 1;
                  }

                  return a.sortTime.localeCompare(b.sortTime);
                });

                return (
                  <div
                    key={cell.dateKey}
                    id={
                      cell.dateKey === localDateKey()
                        ? "recruiting-calendar-today"
                        : undefined
                    }
                    style={{
                      minHeight: 125,
                      background:
                        cell.dateKey === localDateKey()
                          ? "#eff6ff"
                          : cell.inMonth
                          ? "white"
                          : "#f8fafc",
                      padding: 7,
                      opacity: cell.inMonth ? 1 : 0.65,
                      outline:
                        cell.dateKey === localDateKey()
                          ? "3px solid #2563eb"
                          : "none",
                      outlineOffset:
                        cell.dateKey === localDateKey() ? -3 : 0,
                    }}
                  >
                    <div style={{ fontWeight: 900, marginBottom: 5 }}>{cell.day}</div>
                    <div style={{ display: "grid", gap: 5 }}>
                      {dayCalendarItems.map((item) => {
                        if (item.kind === "internal") {
                          const event = item.event;
                          const eventStyle = EVENT_COLORS[event.eventType];

                          return (
                            <div
                              key={event.id}
                              role="button"
                              tabIndex={0}
                              onClick={() =>
                                openEventModal(event, "view")
                              }
                              onKeyDown={(keyEvent) => {
                                if (
                                  keyEvent.key === "Enter" ||
                                  keyEvent.key === " "
                                ) {
                                  openEventModal(event, "view");
                                }
                              }}
                              style={{
                                borderRadius: 7,
                                padding: 6,
                                background: event.completed
                                  ? "#f1f5f9"
                                  : eventStyle.background,
                                color: event.completed
                                  ? "#64748b"
                                  : eventStyle.color,
                                border: event.completed
                                  ? "1px solid #cbd5e1"
                                  : `1px solid ${eventStyle.border}`,
                                borderLeft: event.completed
                                  ? "5px solid #94a3b8"
                                  : `5px solid ${eventStyle.border}`,
                                fontSize: 11,
                                textDecoration: event.completed
                                  ? "line-through"
                                  : "none",
                              }}
                            >
                              <div style={{ fontWeight: 900 }}>
                                {event.eventTime
                                  ? `${formatTime(event.eventTime)} · `
                                  : ""}
                                {eventDisplayLabel(event)}
                              </div>
                              <div>
                                {recruitingEventOrigin(event) ===
                                  "EXTERNAL" && (
                                  <strong
                                    style={{
                                      marginRight: 4,
                                      fontSize: 9,
                                    }}
                                  >
                                    [ESTERNO]
                                  </strong>
                                )}
                                {candidateName(event.candidateId)}
                              </div>
                              {event.notes && (
                                <div
                                  style={{
                                    marginTop: 2,
                                    color: event.completed
                                      ? "#64748b"
                                      : "#475569",
                                  }}
                                >
                                  {event.notes}
                                </div>
                              )}
                              <div
                                style={{
                                  display: "flex",
                                  gap: 5,
                                  marginTop: 5,
                                }}
                              >
                                <button
                                  type="button"
                                  onClick={(clickEvent) => {
                                    clickEvent.stopPropagation();
                                    void toggleEventCompleted(event);
                                  }}
                                  style={{
                                    border: 0,
                                    borderRadius: 5,
                                    padding: "3px 5px",
                                    fontSize: 10,
                                    fontWeight: 800,
                                    cursor: "pointer",
                                  }}
                                >
                                  {event.completed
                                    ? "Riapri"
                                    : "Fatto"}
                                </button>
                                <button type="button" title="Aggiungi alle cose da fare"
                                  onClick={(e) => { e.stopPropagation(); openTodoDraft({
                                    title: [eventDisplayLabel(event), candidateName(event.candidateId)].filter(Boolean).join(" · "),
                                    dueDate: event.eventDate, dueTime: event.eventTime?.slice(0,5),
                                    body: event.notes, linkedKind: event.candidateId ? "candidate" : undefined,
                                    linkedId: event.candidateId || undefined, linkedName: candidateName(event.candidateId),
                                    sourceKey: "hr:"+event.id
                                  }); }}
                                  style={{ ...buttonStyle, padding: "3px 6px", fontSize: 10, background: "#fef3c7" }}>☑ DA FARE</button>
                                <button
                                  type="button"
                                  onClick={(clickEvent) => {
                                    clickEvent.stopPropagation();
                                    void deleteEvent(event);
                                  }}
                                  style={{
                                    border: 0,
                                    background: "#fee2e2",
                                    color: "#991b1b",
                                    borderRadius: 5,
                                    padding: "3px 5px",
                                    fontSize: 10,
                                    fontWeight: 800,
                                    cursor: "pointer",
                                  }}
                                >
                                  Elimina
                                </button>
                              </div>
                            </div>
                          );
                        }

                        if (item.kind === "crm") {
                          const event = item.event;
                          const cleanClient =
                            crmPlainText(event.clientName) ||
                            crmPlainText(event.title) ||
                            "CLIENTE CRM";
                          const zone =
                            crmZone(event) ||
                            crmResolvedZones[event.crmEventId] ||
                            crmZoneHint(event);
                          const mapUrl = crmMapUrl(event);
                          const phones = crmPhoneNumbers(event);

                          const openPhone = () => {
                            if (!phones.length) return;

                            if (phones.length === 1) {
                              window.location.href = `tel:${phones[0].dial}`;
                              return;
                            }

                            setCrmPhoneChoices(phones);
                          };

                          return (
                            <div
                              key={`crm-${event.crmEventId}`}
                              role="button"
                              tabIndex={0}
                              onClick={() =>
                                setCrmDetailEventId(event.id)
                              }
                              onKeyDown={(keyEvent) => {
                                if (
                                  keyEvent.key === "Enter" ||
                                  keyEvent.key === " "
                                ) {
                                  setCrmDetailEventId(event.id);
                                }
                              }}
                              title="Apri dettaglio attività CRM"
                              style={{
                                borderRadius: 7,
                                padding: 7,
                                background: "#ea580c",
                                color: "#ffffff",
                                border: "1px solid #c2410c",
                                borderLeft: "5px solid #9a3412",
                                fontSize: 11,
                                boxShadow:
                                  "0 1px 2px rgba(124,45,18,.18)",
                                cursor: "pointer",
                              }}
                            >
                              <div
                                style={{
                                  fontWeight: 900,
                                  color: "#ffffff",
                                }}
                              >
                                {event.startTime
                                  ? `${event.startTime} · `
                                  : ""}
                                CRM +ENERGIA
                              </div>

                              <div
                                style={{
                                  marginTop: 3,
                                  fontWeight: 900,
                                  color: "#ffffff",
                                  lineHeight: 1.2,
                                }}
                              >
                                {cleanClient}
                              </div>

                              <div
                                style={{
                                  marginTop: 3,
                                  color: "#ffedd5",
                                  fontSize: 10,
                                  fontWeight: 900,
                                }}
                              >
                                {zone || "ZONA NON DISPONIBILE"}
                              </div>

                              <div
                                style={{
                                  display: "flex",
                                  gap: 4,
                                  flexWrap: "wrap",
                                  marginTop: 7,
                                }}
                              >
                                {mapUrl && (
                                  <button
                                    type="button"
                                    onClick={(clickEvent) => {
                                      clickEvent.stopPropagation();
                                      openCrmMap(mapUrl);
                                    }}
                                    style={{
                                      border: 0,
                                      borderRadius: 5,
                                      padding: "4px 6px",
                                      background: "#ffffff",
                                      color: "#c2410c",
                                      fontSize: 9,
                                      fontWeight: 900,
                                      cursor: "pointer",
                                    }}
                                  >
                                    MAPPA
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={(clickEvent) => {
                                    clickEvent.stopPropagation();
                                    setCrmDetailEventId(event.id);
                                  }}
                                  style={{
                                    border: 0,
                                    borderRadius: 5,
                                    padding: "4px 6px",
                                    background: "#ffffff",
                                    color: "#c2410c",
                                    fontSize: 9,
                                    fontWeight: 900,
                                    cursor: "pointer",
                                  }}
                                >
                                  SCHEDA
                                </button>

                                <button type="button" title="Aggiungi alle cose da fare"
                                  onClick={e => { e.stopPropagation(); openTodoDraft({
                                    title: event.title || cleanClient, dueDate: event.startDate,
                                    dueTime: event.startTime?.slice(0,5),
                                    body: [event.notes, "Cliente: "+cleanClient, zone ? "Zona: "+zone : "", event.assignedTo ? "Assegnato a: "+event.assignedTo : ""].filter(Boolean).join("\\n"),
                                    sourceKey: "crm:"+event.crmEventId
                                  }); }}
                                  style={{ border: 0, borderRadius: 5, padding: "4px 6px", background: "#fef3c7", color: "#92400e", fontSize: 9, fontWeight: 900, cursor: "pointer" }}>☑ DA FARE</button>
                                {phones.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={(clickEvent) => {
                                      clickEvent.stopPropagation();
                                      openPhone();
                                    }}
                                    style={{
                                      border: 0,
                                      borderRadius: 5,
                                      padding: "4px 6px",
                                      background: "#ffffff",
                                      color: "#c2410c",
                                      fontSize: 9,
                                      fontWeight: 900,
                                      cursor: "pointer",
                                    }}
                                  >
                                    TELEFONO
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        }

                        const event = item.event;

                        return (
                          <div
                            key={`google-${event.calendar_id}-${event.id}`}
                            role="button"
                            tabIndex={0}
                            onClick={() =>
                              setGoogleDetailEvent(event)
                            }
                            onKeyDown={(keyEvent) => {
                              if (
                                keyEvent.key === "Enter" ||
                                keyEvent.key === " "
                              ) {
                                setGoogleDetailEvent(event);
                              }
                            }}
                            title="Apri dettaglio evento Google"
                            style={{
                              borderRadius: 7,
                              padding: 6,
                              background: "#f8fafc",
                              border: `1px solid ${event.background_color}`,
                              borderLeft: `5px solid ${event.background_color}`,
                              fontSize: 11,
                              cursor: "pointer",
                            }}
                          >
                            <div style={{ fontWeight: 900 }}>
                              {!event.all_day && event.start_time
                                ? `${event.start_time} · `
                                : ""}
                              {event.summary}
                            </div>

                            <div
                              style={{
                                marginTop: 2,
                                color: event.background_color,
                                fontSize: 10,
                                fontWeight: 900,
                              }}
                            >
                              GOOGLE · {event.calendar_name}
                            </div>

                            {event.location && (
                              <div
                                style={{
                                  marginTop: 2,
                                  color: "#475569",
                                }}
                              >
                                {event.location}
                              </div>
                            )}

                            <div
                              style={{
                                marginTop: 6,
                                display: "flex",
                                gap: 6,
                                flexWrap: "wrap",
                              }}
                            >
                              <button type="button" title="Aggiungi alle cose da fare"
                                onClick={e => { e.stopPropagation(); openTodoDraft({
                                  title: event.summary || "Evento Google", dueDate: cell.dateKey,
                                  dueTime: event.all_day ? "" : event.start_time?.slice(0,5),
                                  body: [event.description, event.location ? "Luogo: "+event.location : "", "Calendario: "+event.calendar_name].filter(Boolean).join("\\n"),
                                  sourceKey: "google:"+event.calendar_id+":"+event.id
                                }); }}
                                style={{ border: 0, borderRadius: 6, padding: "4px 7px", background: "#fef3c7", color: "#92400e", fontSize: 10, fontWeight: 900, cursor: "pointer" }}>☑ DA FARE</button>
                              <button
                                type="button"
                                onClick={(clickEvent) => {
                                  clickEvent.stopPropagation();
                                  openGoogleImport(event);
                                }}
                                onKeyDown={(keyEvent) =>
                                  keyEvent.stopPropagation()
                                }
                                style={{
                                  border: 0,
                                  borderRadius: 6,
                                  padding: "4px 7px",
                                  background: "#0f766e",
                                  color: "white",
                                  fontSize: 10,
                                  fontWeight: 900,
                                  cursor: "pointer",
                                }}
                              >
                                IMPORTA
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {section === "map" && (
        <>
          <div
            style={{
              display: "flex",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <button
              type="button"
              onClick={() => {
                setMapView("agents");
                setFocusedCandidateMap(null);
              }}
              style={{
                ...buttonStyle,
                background:
                  mapView === "agents" ? "#0f172a" : "white",
                color:
                  mapView === "agents" ? "white" : "#0f172a",
                border: "1px solid #0f172a",
              }}
            >
              AGENTI ATTIVI
            </button>
            <button
              type="button"
              onClick={() => setMapView("candidates")}
              style={{
                ...buttonStyle,
                background:
                  mapView === "candidates" ? "#2563eb" : "white",
                color:
                  mapView === "candidates" ? "white" : "#1d4ed8",
                border: "1px solid #60a5fa",
              }}
            >
              NOMINATIVI IN LAVORAZIONE
            </button>
          </div>

          <div style={cardStyle}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
                flexWrap: "wrap",
              }}
            >
              <h3 style={{ margin: 0 }}>
                {mapView === "agents"
                  ? "AGENTI ATTIVI"
                  : "NOMINATIVI IN LAVORAZIONE"}
              </h3>

              <button
                type="button"
                disabled={
                  mapRefreshing ||
                  mapBoundariesLoading ||
                  mapCandidateGeocoding
                }
                onClick={() => void refreshRecruitingMap()}
                style={{
                  ...buttonStyle,
                  background: "#0f172a",
                  color: "white",
                  opacity:
                    mapRefreshing ||
                    mapBoundariesLoading ||
                    mapCandidateGeocoding
                      ? 0.65
                      : 1,
                }}
              >
                {mapRefreshing || mapBoundariesLoading
                  ? "↻ AGGIORNAMENTO..."
                  : "↻ AGGIORNA MAPPA"}
              </button>
            </div>

            <div
              style={{
                color: "#64748b",
                fontSize: 13,
                marginTop: 6,
                marginBottom: 12,
              }}
            >
              {mapView === "agents"
                ? "I punti arancioni provengono da GESTIONE AGENTI ATTIVI / ZONE → ASSEGNAZIONE ZONE."
                : "I nominativi provengono dall'elenco CONTATTI e sono colorati in base allo stato."}
              {focusedCandidateMap && (
                <span
                  style={{
                    color: "#1d4ed8",
                    fontWeight: 900,
                  }}
                >
                  {" "}
                  Il punto blu evidenzia {focusedCandidateMap.fullName}.
                </span>
              )}
            </div>

            {mapView === "candidates" &&
              mapCandidateGeocoding && (
                <div
                  style={{
                    marginBottom: 12,
                    padding: "9px 11px",
                    borderRadius: 9,
                    background: "#eff6ff",
                    border: "1px solid #bfdbfe",
                    color: "#1e40af",
                    fontWeight: 800,
                    fontSize: 12,
                  }}
                >
                  Posiziono i nominativi non ancora geolocalizzati:{" "}
                  {mapCandidateGeocodingProgress.done} /{" "}
                  {mapCandidateGeocodingProgress.total}
                </div>
              )}

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10 }}>
              <div>
                <label style={labelStyle}>Visualizzazione</label>
                <select
                  value={mapMode}
                  onChange={(e) => {
                    setMapReturnView(null);
                    setFocusedCandidateMap(null);
                    setFocusedMapAgentId(null);
                    setMapMode(e.target.value as "italy" | "region" | "macroarea");
                  }}
                  style={inputStyle}
                >
                  <option value="italy">ITALIA</option>
                  <option value="region">SINGOLA REGIONE</option>
                  <option value="macroarea">MACROAREA</option>
                </select>
              </div>

              {mapMode === "region" && (
                <div>
                  <label style={labelStyle}>Regione</label>
                  <select value={mapRegion} onChange={(e) => setMapRegion(e.target.value)} style={inputStyle}>
                    {ITALIAN_REGIONS.map((region) => (
                      <option key={region} value={region}>{region}</option>
                    ))}
                  </select>
                </div>
              )}

              {mapMode === "macroarea" && (
                <div>
                  <label style={labelStyle}>Macroarea</label>
                  <select value={mapMacroareaId} onChange={(e) => setMapMacroareaId(e.target.value)} style={inputStyle}>
                    {!macroareas.length && <option value="">Nessuna macroarea creata</option>}
                    {macroareas.map((macro) => (
                      <option key={macro.id} value={macro.id}>{macro.name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div style={{ position: "relative" }}>
                <label style={labelStyle}>DM · MULTISELEZIONE</label>
                <details
                  style={{
                    position: "relative",
                    border: "1px solid #cbd5e1",
                    borderRadius: 9,
                    background: "white",
                  }}
                >
                  <summary
                    style={{
                      minHeight: 40,
                      boxSizing: "border-box",
                      padding: "9px 34px 9px 11px",
                      cursor: "pointer",
                      fontSize: 14,
                      fontWeight: 800,
                      listStylePosition: "inside",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {mapDmFilters.length
                      ? mapDmFilters.join(", ")
                      : "TUTTI I DM"}
                  </summary>
                  <div
                    style={{
                      position: "absolute",
                      zIndex: 1400,
                      top: "calc(100% + 5px)",
                      left: 0,
                      minWidth: "100%",
                      width: "max-content",
                      maxWidth: "min(360px,90vw)",
                      maxHeight: 260,
                      overflowY: "auto",
                      padding: 8,
                      border: "1px solid #cbd5e1",
                      borderRadius: 10,
                      background: "white",
                      boxShadow: "0 12px 30px rgba(15,23,42,.18)",
                    }}
                  >
                    <label
                      style={{
                        display: "flex",
                        gap: 8,
                        alignItems: "center",
                        padding: "7px 8px",
                        borderRadius: 8,
                        cursor: "pointer",
                        fontWeight: 900,
                        background:
                          mapDmFilters.length === 0 ? "#f1f5f9" : "white",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={mapDmFilters.length === 0}
                        onChange={() => {
                          setFocusedMapAgentId(null);
                          setMapDmFilters([]);
                        }}
                      />
                      TUTTI I DM
                    </label>

                    {mapDmOptions.map((dm) => (
                      <label
                        key={dm}
                        style={{
                          display: "flex",
                          gap: 8,
                          alignItems: "center",
                          padding: "7px 8px",
                          borderRadius: 8,
                          cursor: "pointer",
                          background: mapDmFilters.includes(dm)
                            ? "#fff7ed"
                            : "white",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={mapDmFilters.includes(dm)}
                          onChange={(event) => {
                            setFocusedMapAgentId(null);
                            setMapDmFilters((current) => {
                              if (event.target.checked) {
                                return current.includes(dm)
                                  ? current
                                  : [...current, dm];
                              }
                              return current.filter(
                                (item) => item !== dm
                              );
                            });
                          }}
                        />
                        {dm.toLocaleUpperCase("it")}
                      </label>
                    ))}

                    {!mapDmOptions.length && (
                      <div
                        style={{
                          padding: "8px",
                          color: "#64748b",
                          fontSize: 12,
                        }}
                      >
                        Nessun DM di riferimento presente.
                      </div>
                    )}
                  </div>
                </details>
              </div>

              {mapView === "candidates" && (
                <>
                  <div
                    style={{
                      gridColumn: "1 / -1",
                    }}
                  >
                    <label style={labelStyle}>
                      Stato nominativi · MULTISELEZIONE
                    </label>
                    <div
                      style={{
                        display: "flex",
                        gap: 7,
                        flexWrap: "wrap",
                        padding: 9,
                        border: "1px solid #cbd5e1",
                        borderRadius: 10,
                        background: "white",
                      }}
                    >
                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                          padding: "7px 9px",
                          borderRadius: 8,
                          background:
                            mapCandidateStatusFilters.length === 0
                              ? "#0f172a"
                              : "#f8fafc",
                          color:
                            mapCandidateStatusFilters.length === 0
                              ? "white"
                              : "#0f172a",
                          fontWeight: 900,
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={
                            mapCandidateStatusFilters.length === 0
                          }
                          onChange={() =>
                            setMapCandidateStatusFilters([])
                          }
                        />
                        TUTTI GLI STATI
                      </label>

                      {statusDefinitions.map((status) => (
                        <label
                          key={status.code}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                            padding: "7px 9px",
                            borderRadius: 8,
                            background: status.background,
                            color: status.color,
                            border: `2px solid ${status.border}`,
                            fontWeight: 900,
                            cursor: "pointer",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={mapCandidateStatusFilters.includes(
                              status.code
                            )}
                            onChange={(event) => {
                              setFocusedCandidateMap(null);
                              setMapCandidateStatusFilters(
                                (current) => {
                                  if (event.target.checked) {
                                    return current.includes(status.code)
                                      ? current
                                      : [...current, status.code];
                                  }
                                  return current.filter(
                                    (code) => code !== status.code
                                  );
                                }
                              );
                            }}
                          />
                          {status.label}
                        </label>
                      ))}
                    </div>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "end",
                    }}
                  >
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        minHeight: 40,
                        fontWeight: 900,
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={mapShowActiveAgents}
                        onChange={(event) =>
                          setMapShowActiveAgents(
                            event.target.checked
                          )
                        }
                        style={{
                          width: 18,
                          height: 18,
                        }}
                      />
                      MOSTRA ANCHE AGENTI ATTIVI
                    </label>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "end",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setMapCandidateStatusFilters([]);
                        setMapShowActiveAgents(false);
                        setFocusedCandidateMap(null);
                      }}
                      style={{
                        ...buttonStyle,
                        width: "100%",
                        minHeight: 40,
                        background:
                          mapCandidateStatusFilters.length ||
                          mapShowActiveAgents
                            ? "#fee2e2"
                            : "#f1f5f9",
                        color:
                          mapCandidateStatusFilters.length ||
                          mapShowActiveAgents
                            ? "#b91c1c"
                            : "#94a3b8",
                        border: "1px solid #fecaca",
                      }}
                    >
                      AZZERA FILTRI
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>

          <div style={{ ...cardStyle, padding: 10, position: "relative" }}>
            {mapBoundariesLoading && (
              <div style={{ padding: "12px 6px", fontWeight: 800, color: "#475569" }}>
                Caricamento confini regionali e provinciali italiani...
              </div>
            )}
            {mapBoundariesError && (
              <div style={{ padding: "12px 6px", fontWeight: 800, color: "#b91c1c" }}>
                {mapBoundariesError}
              </div>
            )}
            <div
              style={{
                padding: "0 4px 9px",
                color: "#475569",
                fontSize: 12,
                lineHeight: 1.4,
              }}
            >
              Cartina dedicata all'Italia: regioni sempre riconoscibili, province
              colorate in modo diverso e principali città indicate direttamente
              sulla mappa.
            </div>
            <div
              ref={mapElementRef}
              style={{
                height: 600,
                width: "100%",
                borderRadius: 10,
                overflow: "hidden",
                background: "#f8fafc",
              }}
            />

            {focusedCandidateMap && (
              <button
                type="button"
                aria-label="Indietro alla lista nominativi"
                onClick={() => {
                  const candidateId = focusedCandidateMap.candidateId;
                  setFocusedCandidateMap(null);
                  setMapReturnView(null);
                  setSection("contacts");

                  window.setTimeout(() => {
                    document
                      .getElementById(`recruiting-candidate-${candidateId}`)
                      ?.scrollIntoView({
                        behavior: "smooth",
                        block: "center",
                      });
                  }, 80);
                }}
                style={{
                  position: "absolute",
                  right: 22,
                  bottom: 22,
                  zIndex: 1001,
                  border: "1px solid #0f172a",
                  borderRadius: 999,
                  padding: "10px 15px",
                  background: "#0f172a",
                  color: "white",
                  fontWeight: 900,
                  cursor: "pointer",
                  boxShadow: "0 5px 18px rgba(15,23,42,.28)",
                }}
              >
                ← INDIETRO
              </button>
            )}

            {!focusedCandidateMap && mapReturnView && mapMode === "region" && (
              <button
                type="button"
                onClick={() => {
                  setMapMode(mapReturnView.mode);
                  if (mapReturnView.mode === "macroarea") {
                    setMapMacroareaId(mapReturnView.macroareaId);
                  }
                  setMapReturnView(null);
                }}
                style={{
                  position: "absolute",
                  right: 22,
                  bottom: 22,
                  zIndex: 1000,
                  border: "1px solid #0f172a",
                  borderRadius: 999,
                  padding: "10px 15px",
                  background: "#0f172a",
                  color: "white",
                  fontWeight: 900,
                  cursor: "pointer",
                  boxShadow: "0 5px 18px rgba(15,23,42,.28)",
                }}
              >
                ← INDIETRO
              </button>
            )}
          </div>

          {mapView === "agents" ? (
            <div style={cardStyle}>
              <h3 style={{ marginTop: 0 }}>
                Agenti visualizzati ({visibleMapAgents.length})
              </h3>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns:
                    "repeat(auto-fit,minmax(220px,1fr))",
                  gap: 8,
                }}
              >
                {visibleMapAgents.map((agent) => (
                  <div
                    key={agent.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => focusMapAgent(agent)}
                    onKeyDown={(event) => {
                      if (
                        event.key === "Enter" ||
                        event.key === " "
                      ) {
                        event.preventDefault();
                        focusMapAgent(agent);
                      }
                    }}
                    title="Vai a questo agente sulla mappa"
                    style={{
                      border:
                        focusedMapAgentId === agent.id
                          ? "3px solid #f97316"
                          : "1px solid #fed7aa",
                      background:
                        focusedMapAgentId === agent.id
                          ? "#ffedd5"
                          : "#fff7ed",
                      borderRadius: 9,
                      padding:
                        focusedMapAgentId === agent.id ? 8 : 10,
                      cursor: "pointer",
                      boxShadow:
                        focusedMapAgentId === agent.id
                          ? "0 0 0 3px rgba(249,115,22,.12)"
                          : "none",
                    }}
                  >
                    <strong>
                      {agent.firstName} {agent.lastName}
                    </strong>
                    <div style={{ marginTop: 4, fontSize: 13 }}>
                      Cellulare: {agent.phone || "—"}
                    </div>
                    <div style={{ fontSize: 13 }}>
                      Zona: {agent.zone || "—"}
                    </div>
                  </div>
                ))}
                {!visibleMapAgents.length && (
                  <div style={{ color: "#64748b" }}>
                    Nessun agente attivo posizionato nell'area
                    selezionata.
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              <div style={cardStyle}>
                <h3 style={{ marginTop: 0 }}>
                  Nominativi visualizzati (
                  {visibleMapCandidates.length})
                </h3>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns:
                      "repeat(auto-fit,minmax(240px,1fr))",
                    gap: 8,
                  }}
                >
                  {visibleMapCandidates.map((candidate) => {
                    const statusStyle = getStatusDefinition(
                      candidate.status
                    );
                    return (
                      <div
                        key={candidate.id}
                        style={{
                          border: `2px solid ${statusStyle.border}`,
                          background: statusStyle.background,
                          borderRadius: 9,
                          padding: 10,
                        }}
                      >
                        <strong>{candidate.fullName}</strong>
                        <div
                          style={{
                            marginTop: 4,
                            color: statusStyle.color,
                            fontSize: 12,
                            fontWeight: 900,
                          }}
                        >
                          {statusStyle.label}
                        </div>
                        <div style={{ marginTop: 4, fontSize: 13 }}>
                          Cellulare: {candidate.phone || "—"}
                        </div>
                        <div style={{ fontSize: 13 }}>
                          Zona:{" "}
                          {candidate.operationalZone || "—"}
                        </div>
                      </div>
                    );
                  })}
                  {!visibleMapCandidates.length &&
                    !mapCandidateGeocoding && (
                      <div style={{ color: "#64748b" }}>
                        Nessun nominativo con i filtri selezionati
                        è posizionato nell'area.
                      </div>
                    )}
                </div>
              </div>

              {mapShowActiveAgents && (
                <div style={cardStyle}>
                  <h3 style={{ marginTop: 0 }}>
                    Agenti attivi mostrati insieme (
                    {visibleMapAgents.length})
                  </h3>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fit,minmax(220px,1fr))",
                      gap: 8,
                    }}
                  >
                    {visibleMapAgents.map((agent) => (
                      <div
                        key={agent.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => focusMapAgent(agent)}
                        onKeyDown={(event) => {
                          if (
                            event.key === "Enter" ||
                            event.key === " "
                          ) {
                            event.preventDefault();
                            focusMapAgent(agent);
                          }
                        }}
                        title="Vai a questo agente sulla mappa"
                        style={{
                          border:
                            focusedMapAgentId === agent.id
                              ? "3px solid #f97316"
                              : "1px solid #fed7aa",
                          background:
                            focusedMapAgentId === agent.id
                              ? "#ffedd5"
                              : "#fff7ed",
                          borderRadius: 9,
                          padding:
                            focusedMapAgentId === agent.id ? 8 : 10,
                          cursor: "pointer",
                        }}
                      >
                        <strong>
                          {agent.firstName} {agent.lastName}
                        </strong>
                        <div
                          style={{
                            marginTop: 4,
                            fontSize: 13,
                          }}
                        >
                          Zona: {agent.zone || "—"}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      {googleDetailEvent && (
        <div
          className="recruiting-modal-backdrop"
          onClick={() => setGoogleDetailEvent(null)}
        >
          <div
            className="recruiting-modal"
            onClick={(event) => event.stopPropagation()}
            style={{
              width: "min(1100px, 96vw)",
              maxHeight: "92vh",
              padding: 24,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 12,
                alignItems: "flex-start",
                flexWrap: "wrap",
              }}
            >
              <div>
                <div
                  style={{
                    color: googleDetailEvent.background_color,
                    fontSize: 12,
                    fontWeight: 900,
                    marginBottom: 5,
                  }}
                >
                  GOOGLE CALENDAR · {googleDetailEvent.calendar_name}
                </div>
                <h3 style={{ margin: 0, fontSize: 22 }}>
                  {googleDetailEvent.summary || "Evento Google"}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setGoogleDetailEvent(null)}
                style={{
                  ...buttonStyle,
                  background: "#e2e8f0",
                }}
              >
                Chiudi
              </button>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns:
                  "repeat(auto-fit,minmax(210px,1fr))",
                gap: 12,
                marginTop: 18,
              }}
            >
              <div>
                <div style={labelStyle}>Inizio</div>
                <strong>
                  {formatDate(googleDetailEvent.start_date)}
                  {!googleDetailEvent.all_day &&
                  googleDetailEvent.start_time
                    ? ` · ${googleDetailEvent.start_time}`
                    : ""}
                </strong>
              </div>

              <div>
                <div style={labelStyle}>Fine</div>
                <strong>
                  {formatDate(
                    googleDetailEvent.end_date ||
                      googleDetailEvent.start_date
                  )}
                  {!googleDetailEvent.all_day &&
                  googleDetailEvent.end_time
                    ? ` · ${googleDetailEvent.end_time}`
                    : ""}
                </strong>
              </div>

              <div>
                <div style={labelStyle}>Calendario</div>
                <strong>{googleDetailEvent.calendar_name}</strong>
              </div>

              <div>
                <div style={labelStyle}>Tipo</div>
                <strong>
                  {googleDetailEvent.all_day
                    ? "GIORNATA INTERA"
                    : "CON ORARIO"}
                </strong>
              </div>

              {googleDetailEvent.location && (
                <div style={{ gridColumn: "1 / -1" }}>
                  <div style={labelStyle}>Luogo</div>
                  <strong>{googleDetailEvent.location}</strong>
                </div>
              )}
            </div>

            {googleDetailEvent.description && (
              <div
                style={{
                  marginTop: 18,
                  padding: 14,
                  borderRadius: 10,
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  whiteSpace: "pre-wrap",
                  lineHeight: 1.5,
                }}
              >
                {googleDetailEvent.description}
              </div>
            )}

            <div
              style={{
                display: "flex",
                gap: 10,
                flexWrap: "wrap",
                marginTop: 18,
              }}
            >
              {googleDetailEvent.html_link && (
                <button
                  type="button"
                  onClick={() =>
                    window.open(
                      googleDetailEvent.html_link,
                      "_blank",
                      "noopener,noreferrer"
                    )
                  }
                  style={{
                    ...buttonStyle,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    background: "#ffffff",
                    color: "#1f2937",
                    border: "1px solid #cbd5e1",
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      display: "inline-grid",
                      placeItems: "center",
                      width: 25,
                      height: 25,
                      borderRadius: 7,
                      background:
                        "linear-gradient(135deg,#4285f4 0 25%,#34a853 25% 50%,#fbbc05 50% 75%,#ea4335 75%)",
                      color: "white",
                      fontWeight: 950,
                      fontSize: 15,
                    }}
                  >
                    G
                  </span>
                  APRI IN GOOGLE
                </button>
              )}
              {(()=>{const linked=events.find(e=>e.sourceType==="GOOGLE"&&e.sourceExternalId===googleDetailEvent.id&&e.sourceExternalCalendarId===googleDetailEvent.calendar_id&&e.candidateId);return linked?.candidateId?<button type="button" style={{...buttonStyle,background:"#dbeafe",color:"#1d4ed8"}} onClick={()=>{setGoogleDetailEvent(null);openFullContactDetails(linked.candidateId!);}}>📋 SCHEDA AGENTE</button>:null;})()}
              <button type="button" style={{...buttonStyle,background:"#2563eb",color:"white"}} onClick={()=>{const event=googleDetailEvent;setGoogleDetailEvent(null);void openManual(event);}}>✎ MODIFICA EVENTO</button>

              <button type="button"
                onClick={async () => {
                  if (!await confirmAction("Eliminare questo evento Google? Aprirò Google Calendar per completare l'eliminazione sul calendario originale.")) return;
                  if (googleDetailEvent.html_link) window.open(googleDetailEvent.html_link, "_blank", "noopener,noreferrer");
                  else setMessage("Questo evento Google non ha un collegamento per l'eliminazione. Apri Google Calendar e cancellalo da lì.");
                }}
                style={{ ...buttonStyle, background: "#fee2e2", color: "#b91c1c" }}>🗑 ELIMINA IN GOOGLE</button>
              <button
                type="button"
                onClick={() => {
                  const event = googleDetailEvent;
                  setGoogleDetailEvent(null);
                  openGoogleImport(event);
                }}
                style={{
                  ...buttonStyle,
                  background: "#0f766e",
                  color: "white",
                }}
              >
                IMPORTA NEL CALENDARIO
              </button>
            </div>
          </div>
        </div>
      )}

      {googleImportEvent && (
        <div
          className="recruiting-modal-backdrop"
          onClick={() => setGoogleImportEvent(null)}
        >
          <div
            className="recruiting-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 10,
                alignItems: "center",
              }}
            >
              <div>
                <h3 style={{ margin: 0 }}>
                  Importa evento Google
                </h3>
                <div
                  style={{
                    marginTop: 4,
                    color: "#64748b",
                    fontSize: 12,
                    fontWeight: 800,
                  }}
                >
                  {googleImportEvent.calendar_name}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setGoogleImportEvent(null)}
                style={{
                  ...buttonStyle,
                  background: "#e2e8f0",
                }}
              >
                Chiudi
              </button>
            </div>

            <div
              style={{
                marginTop: 12,
                padding: 10,
                borderRadius: 9,
                background: "#f0fdfa",
                border: "1px solid #99f6e4",
              }}
            >
              <strong>{googleImportEvent.summary}</strong>
              {googleImportEvent.location && (
                <div style={{ marginTop: 4, color: "#475569" }}>
                  {googleImportEvent.location}
                </div>
              )}
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns:
                  "repeat(auto-fit,minmax(190px,1fr))",
                gap: 10,
                marginTop: 14,
              }}
            >
              <div style={{ gridColumn: "1 / -1" }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "end",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <label style={{ ...labelStyle, marginBottom: 0 }}>
                    Associa a nominativo
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setGoogleImportNewCandidateOpen((current) => !current);
                      setGoogleImportNewCandidateMessage("");
                    }}
                    style={{
                      ...buttonStyle,
                      padding: "6px 9px",
                      background: "#16a34a",
                      color: "white",
                      fontSize: 11,
                    }}
                  >
                    {googleImportNewCandidateOpen
                      ? "ANNULLA"
                      : "+ AGGIUNGI NOMINATIVO"}
                  </button>
                </div>

                <select
                  value={googleImportCandidateId}
                  onChange={(e) =>
                    setGoogleImportCandidateId(e.target.value)
                  }
                  style={{ ...inputStyle, marginTop: 6 }}
                >
                  <option value="">Senza nominativo</option>
                  {alphabeticalAllCandidates.map((candidate) => (
                    <option
                      key={candidate.id}
                      value={candidate.id}
                    >
                      {candidate.contactScope === "external"
                        ? "[ESTERNO] "
                        : ""}
                      {candidate.fullName}
                    </option>
                  ))}
                </select>

                {googleImportNewCandidateOpen && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: 12,
                      borderRadius: 10,
                      border: "1px solid #86efac",
                      background: "#f0fdf4",
                    }}
                  >
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 900,
                        color: "#166534",
                        marginBottom: 9,
                      }}
                    >
                      NUOVO CONTATTO ESTERNO
                    </div>

                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns:
                          "repeat(auto-fit,minmax(180px,1fr))",
                        gap: 9,
                      }}
                    >
                      <div>
                        <label style={labelStyle}>Nome e cognome *</label>
                        <input
                          value={googleImportNewName}
                          onChange={(e) =>
                            setGoogleImportNewName(
                              e.target.value.toLocaleUpperCase("it")
                            )
                          }
                          placeholder="NOME COGNOME"
                          style={{
                            ...inputStyle,
                            textTransform: "uppercase",
                          }}
                        />
                      </div>

                      <div>
                        <label style={labelStyle}>Città / zona</label>
                        <input
                          value={googleImportNewZone}
                          onChange={(e) =>
                            setGoogleImportNewZone(
                              e.target.value.toLocaleUpperCase("it")
                            )
                          }
                          placeholder="CITTÀ"
                          style={{
                            ...inputStyle,
                            textTransform: "uppercase",
                          }}
                        />
                      </div>

                      <div>
                        <label style={labelStyle}>Telefono</label>
                        <input
                          value={googleImportNewPhone}
                          onChange={(e) =>
                            setGoogleImportNewPhone(e.target.value)
                          }
                          placeholder="+39 ..."
                          style={inputStyle}
                        />
                      </div>

                      <div>
                        <label style={labelStyle}>Email</label>
                        <input
                          type="email"
                          value={googleImportNewEmail}
                          onChange={(e) =>
                            setGoogleImportNewEmail(e.target.value)
                          }
                          style={inputStyle}
                        />
                      </div>

                      <div>
                        <label style={labelStyle}>Segnalatore</label>
                        <input
                          value={googleImportNewReferrer}
                          onChange={(e) =>
                            setGoogleImportNewReferrer(e.target.value)
                          }
                          placeholder="Facoltativo"
                          style={inputStyle}
                        />
                      </div>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        justifyContent: "flex-end",
                        marginTop: 10,
                      }}
                    >
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void createGoogleImportExternalCandidate()
                        }
                        style={{
                          ...buttonStyle,
                          background: "#16a34a",
                          color: "white",
                          opacity: busy ? 0.6 : 1,
                        }}
                      >
                        {busy ? "SALVATAGGIO..." : "SALVA E ASSOCIA"}
                      </button>
                    </div>
                  </div>
                )}

                {googleImportNewCandidateMessage && (
                  <div
                    style={{
                      marginTop: 8,
                      padding: "7px 9px",
                      borderRadius: 8,
                      background: "#ecfdf5",
                      color: "#166534",
                      border: "1px solid #bbf7d0",
                      fontSize: 11,
                      fontWeight: 800,
                    }}
                  >
                    {googleImportNewCandidateMessage}
                  </div>
                )}
              </div>

              <div>
                <label style={labelStyle}>Tipo</label>
                <select
                  value={googleImportType}
                  onChange={(e) =>
                    setGoogleImportType(
                      e.target.value as EventType
                    )
                  }
                  style={inputStyle}
                >
                  {Object.entries(EVENT_LABELS).map(
                    ([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    )
                  )}
                </select>
              </div>

              {googleImportType === "ALTRO" && (
                <div>
                  <label style={labelStyle}>Descrizione tipo</label>
                  <input
                    value={googleImportCustom}
                    onChange={(e) =>
                      setGoogleImportCustom(e.target.value)
                    }
                    style={inputStyle}
                  />
                </div>
              )}

              <div>
                <label style={labelStyle}>Data</label>
                <input
                  type="date"
                  value={googleImportDate}
                  onChange={(e) =>
                    setGoogleImportDate(e.target.value)
                  }
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={labelStyle}>Ora</label>
                <input
                  type="time"
                  value={googleImportTime}
                  onChange={(e) =>
                    setGoogleImportTime(e.target.value)
                  }
                  style={inputStyle}
                />
              </div>

              <div style={{ gridColumn: "1 / -1" }}>
                <label style={labelStyle}>Note</label>
                <textarea
                  rows={4}
                  value={googleImportNotes}
                  onChange={(e) =>
                    setGoogleImportNotes(e.target.value)
                  }
                  style={{
                    ...inputStyle,
                    resize: "vertical",
                  }}
                />
              </div>
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 8,
                flexWrap: "wrap",
                marginTop: 14,
              }}
            >
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void importGoogleEventToInternal()
                }
                style={{
                  ...buttonStyle,
                  background: "#0f766e",
                  color: "white",
                  opacity: busy ? 0.6 : 1,
                }}
              >
                {busy ? "IMPORTAZIONE..." : "IMPORTA NEL CALENDARIO"}
              </button>
            </div>
          </div>
        </div>
      )}

      {crmDetailEvent && (
        <div
          className="recruiting-modal-backdrop"
          onClick={() => setCrmDetailEventId(null)}
        >
          <div
            className="recruiting-modal"
            onClick={(event) => event.stopPropagation()}
            style={{
              width: "min(1100px, 96vw)",
              maxHeight: "92vh",
              padding: 24,
            }}
          >
            {(() => {
              const cleanTitle = crmPlainText(crmDetailEvent.title);
              const cleanNotes = crmPlainText(crmDetailEvent.notes);
              const cleanClient =
                crmPlainText(crmDetailEvent.clientName) ||
                cleanTitle ||
                "CLIENTE CRM";
              const cleanAssignedTo = crmPlainText(
                crmDetailEvent.assignedTo
              );
              const zone =
                crmZone(crmDetailEvent) ||
                crmResolvedZones[crmDetailEvent.crmEventId] ||
                crmZoneHint(crmDetailEvent);
              const address = crmAddress(crmDetailEvent);
              const mapUrl = crmMapUrl(crmDetailEvent) || (address
                ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(address)
                : "");
              const phones = crmPhoneNumbers(crmDetailEvent);

              return (
                <>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 10,
                      alignItems: "center",
                    }}
                  >
                    <div>
                      <h3 style={{ margin: 0 }}>
                        CRM +ENERGIA · {cleanClient}
                      </h3>
                      <div
                        style={{
                          marginTop: 4,
                          color: "#64748b",
                          fontSize: 12,
                          fontWeight: 800,
                        }}
                      >
                        ID CRM #{crmDetailEvent.crmEventId}
                      </div>
                    </div>

                    <button type="button" disabled={busy}
                      onClick={async () => {
                        if (!ctx || !await confirmAction("Eliminare questo appuntamento CRM dal Calendario? L'eliminazione sarà definitiva nella copia del Calendario.")) return;
                        setBusy(true);
                        const { error } = await ctx.client.from("recruiting_crm_events")
                          .delete().eq("id", crmDetailEvent.id);
                        setBusy(false);
                        if (error) setMessage("Errore eliminazione appuntamento CRM: " + error.message);
                        else { setCrmDetailEventId(null); await loadAll(ctx); }
                      }}
                      style={{ ...buttonStyle, background: "#fee2e2", color: "#b91c1c" }}>🗑 ELIMINA</button>
                    <button
                      type="button"
                      onClick={() => setCrmDetailEventId(null)}
                      style={{
                        ...buttonStyle,
                        background: "#e2e8f0",
                      }}
                    >
                      Chiudi
                    </button>
                  </div>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fit,minmax(180px,1fr))",
                      gap: 10,
                      marginTop: 14,
                    }}
                  >
                    <div>
                      <div style={labelStyle}>Cliente</div>
                      <strong>{cleanClient}</strong>
                    </div>

                    <div>
                      <div style={labelStyle}>Data e ora</div>
                      <strong>
                        {formatDate(crmDetailEvent.startDate)}
                        {crmDetailEvent.startTime
                          ? ` · ${crmDetailEvent.startTime}`
                          : ""}
                      </strong>
                    </div>

                    <div>
                      <div style={labelStyle}>Zona</div>
                      <strong>{zone || "—"}</strong>
                    </div>
                    <div style={{ gridColumn: "1 / -1" }}>
                      <div style={labelStyle}>Indirizzo appuntamento</div>
                      <strong style={{ overflowWrap: "anywhere" }}>{address || "Via e numero civico non presenti nel CRM"}</strong>
                      {!address && mapUrl && (
                        <div style={{ fontSize: 12, marginTop: 5, color: "#475569" }}>
                          Il CRM contiene un link alla posizione: usa il pulsante MAPPA o COPIA LINK.
                        </div>
                      )}
                      {!address && !mapUrl && zone && (
                        <div style={{ fontSize: 12, marginTop: 5, color: "#475569" }}>Località indicata: {zone}</div>
                      )}
                    </div>

                    <div>
                      <div style={labelStyle}>In carico a</div>
                      <strong>{cleanAssignedTo || "—"}</strong>
                    </div>

                    {cleanTitle && (
                      <div
                        style={{
                          gridColumn: "1 / -1",
                        }}
                      >
                        <div style={labelStyle}>Attività / stato CRM</div>
                        <strong>{cleanTitle}</strong>
                      </div>
                    )}
                  </div>

                  {cleanNotes && (
                    <div
                      style={{
                        marginTop: 14,
                        padding: 12,
                        borderRadius: 9,
                        background: "#fff7ed",
                        border: "1px solid #fed7aa",
                        whiteSpace: "pre-wrap",
                        lineHeight: 1.45,
                      }}
                    >
                      {cleanNotes}
                    </div>
                  )}

                  <div
                    style={{
                      display: "flex",
                      gap: 8,
                      flexWrap: "wrap",
                      marginTop: 14,
                    }}
                  >
                    {onOpenAppointment && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const crmEventId =
                              crmDetailEvent.crmEventId;
                            setCrmDetailEventId(null);
                            onOpenAppointment(
                              crmEventId,
                              "view"
                            );
                          }}
                          style={{
                            ...buttonStyle,
                            background: "#2563eb",
                            color: "white",
                          }}
                        >
                          APRI IN APPUNTAMENTI
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const crmEventId =
                              crmDetailEvent.crmEventId;
                            setCrmDetailEventId(null);
                            onOpenAppointment(
                              crmEventId,
                              "reschedule"
                            );
                          }}
                          style={{
                            ...buttonStyle,
                            background: "#f97316",
                            color: "white",
                          }}
                        >
                          RIPROGRAMMA
                        </button>
                      </>
                    )}

                    {mapUrl && (
                      <>
                        <button type="button" onClick={() => openCrmMap(mapUrl)}
                          style={{ ...buttonStyle, background: "#ea580c", color: "white" }}>MAPPA</button>
                        <button type="button" onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(mapUrl);
                            setMessage("Link Google Maps copiato: incollalo in Chrome o Google Maps.");
                          } catch {
                            window.prompt("Copia il link della mappa:", mapUrl);
                          }
                        }} style={{ ...buttonStyle, background: "#dbeafe", color: "#1d4ed8" }}>
                          📋 COPIA LINK MAPPA
                        </button>
                        <a href={mapUrl} target="_self" rel="noreferrer"
                          style={{ fontWeight: 800, color: "#2563eb", padding: "10px 6px", overflowWrap: "anywhere" }}>
                          APRI LINK GOOGLE MAPS
                        </a>
                      </>
                    )}

                    {phones.map((phone) => (
                      <button
                        key={phone.dial}
                        type="button"
                        onClick={() => {
                          window.location.href = `tel:${phone.dial}`;
                        }}
                        style={{
                          ...buttonStyle,
                          background: "#16a34a",
                          color: "white",
                        }}
                      >
                        ☎ {phone.display}
                      </button>
                    ))}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {callbackOpen && (
        <div className="recruiting-modal-backdrop" onClick={()=>setCallbackOpen(false)} style={{zIndex:10000}}>
          <div role="dialog" aria-modal="true" aria-label="Da richiamare" onClick={e=>e.stopPropagation()} style={{background:"white",color:"#0f172a",borderRadius:14,padding:16,width:"min(680px, 94vw)",maxHeight:"85vh",overflowY:"auto",boxSizing:"border-box"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}><h3>DA RICHIAMARE ({callbackList.length})</h3><button type="button" style={buttonStyle} onClick={()=>setCallbackOpen(false)}>Chiudi</button></div>
            {callbackError && <p role="alert" style={{color:"#b91c1c"}}>{callbackError}</p>}
            {!callbackList.length && <p>Nessun nominativo da richiamare.</p>}
            {callbackList.map(c=><div key={c.id} style={{display:"flex",alignItems:"center",flexWrap:"wrap",gap:8,borderBottom:"1px solid #e2e8f0",padding:"12px 0"}}>
              <div style={{flex:"1 1 180px",minWidth:0,overflowWrap:"anywhere"}}><strong>{c.fullName}</strong><div style={{fontSize:12,color:"#64748b"}}>{new Date(c.callbackRequestedAt!).toLocaleString("it-IT")}</div></div>
              <button type="button" title="Apri scheda" aria-label={"Apri scheda "+c.fullName} style={buttonStyle} onClick={()=>{setCallbackOpen(false);setSection("all_contacts");openCandidateFullDetails(c.id);}}>📄</button>
              {phoneHref(c.phone) && <a aria-label={"Chiama "+c.fullName} title={c.phone} href={phoneHref(c.phone)} style={{...buttonStyle,textDecoration:"none",background:"#dcfce7",color:"#166534"}}>☎</a>}
              <button type="button" title="Rimuovi dalla lista" aria-label={"Rimuovi "+c.fullName} disabled={callbackBusy} style={{...buttonStyle,background:"#fee2e2",color:"#991b1b"}} onClick={()=>void changeCallback(c,true)}>🗑</button>
            </div>)}
          </div>
        </div>
      )}
      {crmPhoneChoices.length > 0 && (
        <div
          className="recruiting-modal-backdrop"
          onClick={() => setCrmPhoneChoices([])}
        >
          <div
            className="recruiting-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 10,
                alignItems: "center",
              }}
            >
              <h3 style={{ margin: 0 }}>
                Scegli il numero da chiamare
              </h3>
              <button
                type="button"
                onClick={() => setCrmPhoneChoices([])}
                style={{
                  ...buttonStyle,
                  background: "#e2e8f0",
                }}
              >
                Chiudi
              </button>
            </div>

            <div
              style={{
                display: "grid",
                gap: 8,
                marginTop: 14,
              }}
            >
              {crmPhoneChoices.map((phone) => (
                <button
                  key={phone.dial}
                  type="button"
                  onClick={() => {
                    setCrmPhoneChoices([]);
                    window.location.href = `tel:${phone.dial}`;
                  }}
                  style={{
                    ...buttonStyle,
                    minHeight: 44,
                    background: "#16a34a",
                    color: "white",
                    fontSize: 14,
                  }}
                >
                  ☎ {phone.display}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {eventModalId && eventModalEvent && (
        <div
          className="recruiting-modal-backdrop"
          onClick={() => setEventModalId(null)}
        >
          <div
            className="recruiting-modal"
            onClick={(event) => event.stopPropagation()}
            style={{
              width: "min(1100px, 96vw)",
              maxHeight: "92vh",
              padding: 24,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 10,
                alignItems: "center",
              }}
            >
              <h3 style={{ margin: 0 }}>
                {eventModalMode === "edit"
                  ? "Modifica attività"
                  : "Dettaglio attività"}
              </h3>
              <button
                type="button"
                onClick={() => setEventModalId(null)}
                style={{ ...buttonStyle, background: "#e2e8f0" }}
              >
                Chiudi
              </button>
            </div>

            {eventModalMode === "view" ? (
              <div style={{ display: "grid", gap: 10, marginTop: 14 }}>
                <div>
                  <strong>{eventDisplayLabel(eventModalEvent)}</strong>
                </div>
                <div>
                  Data: <strong>{formatDate(eventModalEvent.eventDate)}</strong>
                  {eventModalEvent.eventTime && (
                    <> · {formatTime(eventModalEvent.eventTime)}</>
                  )}
                </div>
                <div>
                  Contatto:{" "}
                  <strong>
                    {candidateName(eventModalEvent.candidateId)}
                  </strong>
                </div>
                {eventModalEvent.notes && (
                  <div
                    style={{
                      whiteSpace: "pre-wrap",
                      padding: 10,
                      borderRadius: 9,
                      background: "#f8fafc",
                    }}
                  >
                    {eventModalEvent.notes}
                  </div>
                )}

                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    flexWrap: "wrap",
                    marginTop: 6,
                  }}
                >
                  {eventModalEvent.candidateId && (
                    <button
                      type="button"
                      onClick={() =>
                        openFullContactDetails(eventModalEvent.candidateId!)
                      }
                      style={{
                        ...buttonStyle,
                        background: "#dbeafe",
                        color: "#1d4ed8",
                      }}
                    >
                      SCHEDA
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      openEventModal(eventModalEvent, "edit")
                    }
                    style={{
                      ...buttonStyle,
                      background: "#ffedd5",
                      color: "#c2410c",
                    }}
                  >
                    MODIFICA ATTIVITÀ
                  </button>
                  <button type="button" disabled={busy}
                    onClick={() => void deleteEvent(eventModalEvent)}
                    style={{ ...buttonStyle, background: "#fee2e2", color: "#b91c1c" }}>
                    🗑 ELIMINA
                  </button>
                </div>
              </div>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns:
                    "repeat(auto-fit,minmax(180px,1fr))",
                  gap: 10,
                  marginTop: 14,
                }}
              >
                <div>
                  <label style={labelStyle}>Contatto</label>
                  <select
                    value={eventEditCandidateId}
                    onChange={(e) =>
                      setEventEditCandidateId(e.target.value)
                    }
                    style={inputStyle}
                  >
                    <option value="">Senza contatto</option>
                    {alphabeticalAllCandidates.map((candidate) => (
                      <option
                        key={candidate.id}
                        value={candidate.id}
                      >
                        {candidate.contactScope === "external"
                          ? "[ESTERNO] "
                          : ""}
                        {candidate.fullName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={labelStyle}>Tipo</label>
                  <select
                    value={eventEditType}
                    onChange={(e) =>
                      setEventEditType(
                        e.target.value as EventType
                      )
                    }
                    style={inputStyle}
                  >
                    {Object.entries(EVENT_LABELS).map(
                      ([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      )
                    )}
                  </select>
                </div>

                {eventEditType === "ALTRO" && (
                  <div>
                    <label style={labelStyle}>Specifica</label>
                    <input
                      value={eventEditCustom}
                      onChange={(e) =>
                        setEventEditCustom(e.target.value)
                      }
                      style={inputStyle}
                    />
                  </div>
                )}

                <div>
                  <label style={labelStyle}>Data</label>
                  <input
                    type="date"
                    value={eventEditDate}
                    onChange={(e) =>
                      setEventEditDate(e.target.value)
                    }
                    style={inputStyle}
                  />
                </div>

                <div>
                  <label style={labelStyle}>Ora</label>
                  <input
                    type="time"
                    value={eventEditTime}
                    onChange={(e) =>
                      setEventEditTime(e.target.value)
                    }
                    style={inputStyle}
                  />
                </div>

                <div style={{ gridColumn: "1 / -1" }}>
                  <label style={labelStyle}>Note</label>
                  <textarea
                    value={eventEditNotes}
                    onChange={(e) =>
                      setEventEditNotes(e.target.value)
                    }
                    rows={4}
                    style={{ ...inputStyle, resize: "vertical" }}
                  />
                </div>

                <div style={{ gridColumn: "1 / -1" }}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void saveEventChanges()}
                    style={{
                      ...buttonStyle,
                      background: "#f97316",
                      color: "white",
                    }}
                  >
                    SALVA MODIFICHE
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {calendarContactPreviewId && calendarContactPreview && (
        <div
          className="recruiting-modal-backdrop"
          onClick={() => setCalendarContactPreviewId(null)}
        >
          <div
            className="recruiting-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 10,
                alignItems: "center",
                flexWrap: "wrap",
              }}
            >
              <div>
                <h3 style={{ margin: 0 }}>
                  {calendarContactPreview.fullName}
                </h3>
                <div style={{ color: "#64748b", marginTop: 4 }}>
                  Scheda in sola lettura
                </div>
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {calendarContactPreview.phone && (
                  <a
                    href={phoneHref(calendarContactPreview.phone)}
                    style={{
                      ...buttonStyle,
                      display: "inline-flex",
                      alignItems: "center",
                      textDecoration: "none",
                      background: "#dcfce7",
                      color: "#166534",
                      border: "1px solid #86efac",
                    }}
                  >
                    ☎ TEL
                  </a>
                )}
                {calendarContactPreview.email && (
                  <a
                    href={emailHref(calendarContactPreview.email)}
                    style={{
                      ...buttonStyle,
                      display: "inline-flex",
                      alignItems: "center",
                      textDecoration: "none",
                      background: "#dbeafe",
                      color: "#1d4ed8",
                      border: "1px solid #93c5fd",
                    }}
                  >
                    ✉ MAIL
                  </a>
                )}
                <button
                  type="button"
                  onClick={() =>
                    openFullContactDetails(
                      calendarContactPreview.id
                    )
                  }
                  style={{
                    ...buttonStyle,
                    background: "#2563eb",
                    color: "white",
                  }}
                >
                  SCHEDA COMPLETA
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCalendarContactPreviewId(null)
                  }
                  style={{ ...buttonStyle, background: "#e2e8f0" }}
                >
                  Chiudi
                </button>
              </div>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns:
                  "repeat(auto-fit,minmax(180px,1fr))",
                gap: 10,
                marginTop: 16,
              }}
            >
              <div>
                <strong>Città:</strong>{" "}
                {(calendarContactPreview.operationalZone || "—").toLocaleUpperCase("it")}
              </div>
              <div>
                <strong>Provincia:</strong>{" "}
                {(calendarContactPreview.provinceCode || "—").toLocaleUpperCase("it")}
              </div>
              <div>
                <strong>Regione:</strong>{" "}
                {(calendarContactPreview.region || "—").toLocaleUpperCase("it")}
              </div>
              <div><strong>Telefono:</strong> {calendarContactPreview.phone || "—"}</div>
              <div>
                <strong>Settore energia:</strong>{" "}
                {calendarContactPreview.sectorEnergy
                  ? `SI${calendarContactPreview.companyName ? ` · ${calendarContactPreview.companyName}` : ""}`
                  : `NO${calendarContactPreview.sectorOther ? ` · ${calendarContactPreview.sectorOther}` : ""}`}
              </div>
              <div>
                <strong>Stato:</strong>{" "}
                {getStatusDefinition(calendarContactPreview.status).label}
              </div>
              {calendarContactPreview.status === "INOLTRATO_A" && (
                <div>
                  <strong>Inoltrato a:</strong>{" "}
                  {calendarContactPreview.forwardedTo || "—"}
                </div>
              )}

              <div
                style={{
                  gridColumn: "1 / -1",
                  minWidth: 0,
                  overflowWrap: "anywhere",
                }}
              >
                <strong>Email:</strong>{" "}
                {calendarContactPreview.email || "—"}
              </div>
            </div>

            <div style={{ marginTop: 18 }}>
              <h4 style={{ marginBottom: 8 }}>Note</h4>
              <div style={{ display: "grid", gap: 8 }}>
                {calendarContactPreviewNotes.map((note) => (
                  <div
                    key={note.id}
                    style={{
                      border: "1px solid #e2e8f0",
                      borderRadius: 9,
                      padding: 10,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        gap: 8,
                        alignItems: "center",
                        flexWrap: "wrap",
                      }}
                    >
                      <strong>Ultima nota ({formatDate(note.noteDate)}):</strong><button type="button" aria-label="Riassumi nota con ChatGPT" title="Riassumi nota con ChatGPT" onClick={async e=>{e.stopPropagation();const chatWindow=reserveChatGPTWindow();const prompt="Riassumi questa nota di recruiting in italiano in massimo 3-4 punti molto brevi, per un totale indicativo di 50-70 parole. Elimina dettagli secondari e ripetizioni. Mantieni solo interesse del candidato, criticità principali, accordi e prossima azione, se presenti. Non inventare informazioni e non aggiungere introduzioni.\n\n"+note.noteText;const copied=await copyPlainText(prompt);if(!copied){chatWindow?.close();setMessage("Impossibile copiare la nota.");return;}setMessage("Richiesta copiata: incollala in ChatGPT e inviala.");navigateChatGPT(prompt,"6b0eb994-59c8-83ed-a1c4-d6f77e66e7f5",chatWindow);}} style={{border:"1px solid #a7f3d0",background:"#ecfdf5",color:"#047857",borderRadius:8,padding:"6px 10px",fontSize:12,fontWeight:700,cursor:"pointer"}}><svg aria-hidden="true" width="24" height="24" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round">{[0,60,120,180,240,300].map(angle=><path key={angle} transform={`rotate(${angle} 24 24)`} d="M24 7 C14 1 5 10 9 20 L24 29 L33 24 L33 14 L24 9 L15 14 L15 24"/>)}</svg></button>{noteSummaryButton(note)}
                    </div>
                    <div
                      style={{
                        marginTop: 5,
                        whiteSpace: "pre-wrap",
                      }}
                    >
                      {note.noteText}
                    </div>
                  </div>
                ))}
                {!calendarContactPreviewNotes.length && (
                  <div style={{ color: "#64748b" }}>
                    Nessuna nota inserita.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {section === "hr_notes" && (
        <div style={cardStyle}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 10,
              alignItems: "center",
              flexWrap: "wrap",
            }}
          >
            <div>
              <h3 style={{ margin: 0 }}>
                SINCRONIZZAZIONE HR SPECIALIST
              </h3>
              <div
                style={{
                  marginTop: 4,
                  color: "#64748b",
                  fontSize: 13,
                }}
              >
                {hrIncomingCandidates.length} in arrivo ·{" "}
                {hrOutgoingPendingCount} in uscita
              </div>
            </div>
          </div>

          <div
            style={{
              marginTop: 14,
              borderRadius: 12,
              border: `2px solid ${
                performaStatus?.connected
                  ? "#22c55e"
                  : performaStatus?.needs_reconnect
                  ? "#f59e0b"
                  : "#cbd5e1"
              }`,
              background: performaStatus?.connected
                ? "#f0fdf4"
                : performaStatus?.needs_reconnect
                ? "#fffbeb"
                : "#f8fafc",
              padding: 12,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
                flexWrap: "wrap",
              }}
            >
              <div>
                <div
                  style={{
                    fontWeight: 900,
                    color: "#0f172a",
                    fontSize: 14,
                  }}
                >
                  PERFORMA RECRUIT
                </div>
                <div
                  style={{
                    marginTop: 3,
                    color: performaStatus?.connected
                      ? "#15803d"
                      : performaStatus?.needs_reconnect
                      ? "#b45309"
                      : "#64748b",
                    fontSize: 12,
                    fontWeight: 800,
                  }}
                >
                  {performaStatus?.connected
                    ? `● COLLEGATO · controllo automatico ogni ${Number(
                        performaStatus.automatic_sync_minutes || 5
                      )} minuti`
                    : performaStatus?.needs_reconnect
                    ? "● SESSIONE SCADUTA · ricollega Performa"
                    : "● NON COLLEGATO"}
                </div>
                {performaStatus?.connected &&
                  performaStatus?.last_sync_at && (
                    <div
                      style={{
                        marginTop: 3,
                        color: "#64748b",
                        fontSize: 11,
                      }}
                    >
                      Ultimo controllo{" "}
                      {new Date(
                        performaStatus.last_sync_at
                      ).toLocaleString("it-IT", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                      {" · "}
                      {Number(
                        performaStatus.last_candidate_count || 0
                      )}{" "}
                      nominativi letti
                    </div>
                  )}
              </div>

              <div
                style={{
                  display: "flex",
                  gap: 7,
                  flexWrap: "wrap",
                }}
              >
                {performaStatus?.connected && (
                  <>
                    <button
                      type="button"
                      disabled={performaBusy}
                      onClick={() => void syncPerformaNow()}
                      style={{
                        ...buttonStyle,
                        background: "#16a34a",
                        color: "white",
                        opacity: performaBusy ? 0.6 : 1,
                      }}
                    >
                      {performaBusy
                        ? "SINCRONIZZO..."
                        : "SINCRONIZZA ORA"}
                    </button>
                    <button
                      type="button"
                      disabled={performaBusy}
                      onClick={() => void disconnectPerforma()}
                      style={{
                        ...buttonStyle,
                        background: "#fee2e2",
                        color: "#b91c1c",
                        border: "1px solid #fecaca",
                        opacity: performaBusy ? 0.6 : 1,
                      }}
                    >
                      SCOLLEGA
                    </button>
                  </>
                )}

                {!performaStatus?.connected && (
                  <button
                    type="button"
                    disabled={performaBusy}
                    onClick={() =>
                      setPerformaSetupOpen((current) => !current)
                    }
                    style={{
                      ...buttonStyle,
                      background: "#2563eb",
                      color: "white",
                      opacity: performaBusy ? 0.6 : 1,
                    }}
                  >
                    {performaSetupOpen
                      ? "CHIUDI"
                      : "COLLEGA PERFORMA"}
                  </button>
                )}
              </div>
            </div>

            {performaStatus?.last_sync_error && (
              <div
                style={{
                  marginTop: 8,
                  padding: "8px 9px",
                  borderRadius: 8,
                  background: "#fff7ed",
                  border: "1px solid #fed7aa",
                  color: "#9a3412",
                  fontSize: 12,
                  fontWeight: 800,
                }}
              >
                {performaStatus.last_sync_error}
              </div>
            )}

            {performaSetupOpen && !performaStatus?.connected && (
              <div
                style={{
                  marginTop: 12,
                  borderTop: "1px solid #e2e8f0",
                  paddingTop: 12,
                }}
              >
                <div
                  style={{
                    marginBottom: 10,
                    color: "#475569",
                    fontSize: 12,
                    lineHeight: 1.45,
                  }}
                >
                  Al primo collegamento i nominativi già presenti su
                  Performa vengono registrati come base e{" "}
                  <strong>non vengono caricati in massa</strong>.
                  Da quel momento, ogni nuovo ID Performa finirà in{" "}
                  <strong>IN ARRIVO</strong> con dati e note già
                  presenti nella scheda.
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns:
                      "repeat(auto-fit,minmax(210px,1fr))",
                    gap: 9,
                    alignItems: "end",
                  }}
                >
                  <div>
                    <label style={labelStyle}>
                      Username Performa
                    </label>
                    <input
                      value={performaUsername}
                      onChange={(event) =>
                        setPerformaUsername(event.target.value)
                      }
                      autoComplete="username"
                      placeholder="Username / email"
                      style={inputStyle}
                    />
                  </div>

                  <div>
                    <label style={labelStyle}>
                      Password Performa
                    </label>
                    <div
                      style={{
                        display: "flex",
                        gap: 6,
                      }}
                    >
                      <input
                        type={
                          performaShowPassword
                            ? "text"
                            : "password"
                        }
                        value={performaPassword}
                        onChange={(event) =>
                          setPerformaPassword(
                            event.target.value
                          )
                        }
                        autoComplete="current-password"
                        placeholder="Password"
                        style={{
                          ...inputStyle,
                          flex: 1,
                        }}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setPerformaShowPassword(
                            (current) => !current
                          )
                        }
                        style={{
                          ...buttonStyle,
                          padding: "7px 9px",
                          background: "#e2e8f0",
                        }}
                      >
                        {performaShowPassword ? "NASCONDI" : "MOSTRA"}
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={performaBusy}
                    onClick={() =>
                      void connectPerformaWithPassword()
                    }
                    style={{
                      ...buttonStyle,
                      minHeight: 42,
                      background: "#2563eb",
                      color: "white",
                      opacity: performaBusy ? 0.6 : 1,
                    }}
                  >
                    {performaBusy
                      ? "COLLEGAMENTO..."
                      : "COLLEGA CON LOGIN"}
                  </button>
                </div>

                <div
                  style={{
                    marginTop: 10,
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setPerformaTokenSetupOpen(
                        (current) => !current
                      )
                    }
                    style={{
                      ...buttonStyle,
                      background: "#f1f5f9",
                      color: "#334155",
                    }}
                  >
                    {performaTokenSetupOpen
                      ? "NASCONDI COLLEGAMENTO TOKEN"
                      : "LOGIN MICROSOFT / COLLEGAMENTO TOKEN"}
                  </button>
                  <span
                    style={{
                      color: "#64748b",
                      fontSize: 11,
                    }}
                  >
                    Usa questa modalità solo se il login diretto non
                    viene accettato.
                  </span>
                </div>

                {performaTokenSetupOpen && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: 10,
                      borderRadius: 9,
                      background: "#fff",
                      border: "1px solid #cbd5e1",
                    }}
                  >
                    <div
                      style={{
                        color: "#475569",
                        fontSize: 11,
                        lineHeight: 1.45,
                        marginBottom: 7,
                      }}
                    >
                      Apri Performa → F12 → Network → cerca{" "}
                      <strong>token</strong> → clicca la richiesta
                      verso <strong>openid-connect/token</strong> →
                      Response. Copia l'intero JSON e incollalo{" "}
                      <strong>qui dentro</strong>. Non inviarlo in
                      chat: access token e refresh token sono
                      credenziali sensibili e vengono cifrati prima
                      di essere conservati.
                    </div>

                    <textarea
                      rows={5}
                      value={performaTokenPayload}
                      onChange={(event) =>
                        setPerformaTokenPayload(
                          event.target.value
                        )
                      }
                      placeholder='{"access_token":"...","refresh_token":"...","expires_in":...}'
                      style={{
                        ...inputStyle,
                        resize: "vertical",
                        fontFamily:
                          "ui-monospace,SFMono-Regular,Menlo,monospace",
                        fontSize: 11,
                      }}
                    />

                    <button
                      type="button"
                      disabled={performaBusy}
                      onClick={() =>
                        void connectPerformaWithTokens()
                      }
                      style={{
                        ...buttonStyle,
                        marginTop: 8,
                        background: "#0f766e",
                        color: "white",
                        opacity: performaBusy ? 0.6 : 1,
                      }}
                    >
                      {performaBusy
                        ? "COLLEGAMENTO..."
                        : "SALVA TOKEN E COLLEGA"}
                    </button>
                  </div>
                )}
              </div>
            )}

            {performaMessage && (
              <div
                style={{
                  marginTop: 9,
                  padding: "8px 9px",
                  borderRadius: 8,
                  background: "#ffffff",
                  border: "1px solid #e2e8f0",
                  color: "#334155",
                  fontSize: 12,
                  fontWeight: 800,
                  whiteSpace: "pre-wrap",
                }}
              >
                {performaMessage}
              </div>
            )}
          </div>

          <div className="hr-sync-columns">
            <div
              style={{
                display: "grid",
                gap: 10,
                alignContent: "start",
              }}
            >
              <div
                style={{
                  padding: "11px 12px",
                  borderRadius: 10,
                  background: "#ecfeff",
                  border: "1px solid #a5f3fc",
                  color: "#0f766e",
                  fontSize: 13,
                  fontWeight: 900,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <span>
                  IN ARRIVO ({hrIncomingCandidates.length})
                </span>

                {incomingNotificationPermission !== "granted" && (
                  <button
                    type="button"
                    onClick={() =>
                      void enableIncomingNotifications()
                    }
                    style={{
                      ...buttonStyle,
                      padding: "6px 9px",
                      background: "#0f766e",
                      color: "white",
                    }}
                  >
                    ATTIVA NOTIFICHE
                  </button>
                )}
              </div>

              {visibleExistingHrAlerts.length > 0 && (
                <div id="hr-new-notes-alerts" style={{border:"2px solid #f59e0b",background:"#fffbeb",borderRadius:12,padding:12,marginBottom:12}}>
                  <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap",marginBottom:4}}>
                    <strong style={{color:"#92400e"}}>NUOVE NOTE HR SU CANDIDATI GIÀ IMPORTATI ({visibleExistingHrAlerts.length})</strong>
                    <button type="button" disabled={markingHrAlerts} onClick={()=>void markAllExistingHrAlertsRead()} style={{background:"#15803d",color:"#fff",border:"none",borderRadius:999,padding:"9px 16px",fontWeight:700,cursor:markingHrAlerts?"wait":"pointer",boxShadow:"0 2px 6px #14532d22"}}>
                      ✓ {markingHrAlerts ? "Salvataggio..." : "Segna tutte come lette"}
                    </button>
                  </div>
                  {[...visibleExistingHrAlerts].sort((a,b)=>b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || a.candidateName.localeCompare(b.candidateName,"it")).map(note=>(
                    <div key={note.id} style={{borderTop:"1px solid #fcd34d",paddingTop:10,marginTop:10}}>
                      <div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"center",flexWrap:"wrap"}}>
                        <strong>{note.candidateName} · {formatDate(note.date)}</strong>
                        <div style={{display:"flex",gap:7,alignItems:"center",flexWrap:"wrap"}}>
                          <button type="button" onClick={()=>void navigator.clipboard.writeText(visibleHrNoteText(note.text)).then(()=>setMessage("Nota copiata negli appunti.")).catch(()=>setMessage("Impossibile copiare la nota."))} style={{background:"#fff",color:"#1d4ed8",border:"1px solid #93c5fd",borderRadius:999,padding:"7px 13px",fontSize:12,fontWeight:700,cursor:"pointer"}}>📋 Copia</button>
                          <button type="button" onClick={()=>{if(note.candidateId){openFullContactDetails(note.candidateId);}else{setMessage("Scheda contatto non collegata a questa nota.");}}} style={{background:"#0f766e",color:"#fff",border:"none",borderRadius:999,padding:"7px 13px",fontSize:12,fontWeight:700,cursor:"pointer"}}>↗ Scheda contatto</button>
                          <button type="button" disabled={markingHrAlerts} onClick={()=>void markExistingHrAlertRead(note.id)} style={{background:"#2563eb",color:"#fff",border:"none",borderRadius:999,padding:"7px 13px",fontSize:12,fontWeight:700,cursor:"pointer",whiteSpace:"nowrap"}}>✓ Segna come letta</button>
                        </div>
                      </div>
                      <div style={{whiteSpace:"pre-wrap",fontSize:13,marginTop:6}}>{visibleHrNoteText(note.text)}</div>
                    </div>
                  ))}
                </div>
              )}
              {newHrNoteAlerts.length > 0 && (
                <div style={{border:"2px solid #f59e0b",background:"#fffbeb",borderRadius:12,padding:12,marginBottom:12}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
                    <strong style={{color:"#92400e"}}>NUOVE NOTE RICEVUTE DA HR ({newHrNoteAlerts.length})</strong>
                    <button type="button" onClick={()=>setNewHrNoteAlerts([])}>Segna come lette</button>
                  </div>
                  {newHrNoteAlerts.map(note => (
                    <div key={note.id} style={{borderTop:"1px solid #fcd34d",paddingTop:8,marginTop:8,fontSize:13}}>
                      <strong>{note.candidateName}</strong> · {note.date}
                      <div style={{whiteSpace:"pre-wrap",marginTop:4}}>{note.text}</div>
                    </div>
                  ))}
                </div>
              )}
              {hrIncomingCandidates.map((incoming) => (
                <div
                  key={incoming.id}
                  style={{
                    border: "3px solid #2dd4bf",
                    borderRadius: 11,
                    padding: 13,
                    background: "white",
                    boxShadow:
                      "0 2px 8px rgba(15,23,42,.06)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 10,
                      alignItems: "flex-start",
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <div
                        style={{
                          color: "#0f766e",
                          fontSize: 11,
                          fontWeight: 900,
                          marginBottom: 4,
                        }}
                      >
                        NUOVO NOMINATIVO · {incoming.sourceSystem}
                      </div>
                      <strong style={{ fontSize: 16 }}>
                        {incoming.fullName}
                      </strong>
                      {performaCvs.some(cv => cv.source_candidate_id === incoming.sourceCandidateId) && (
                        <button type="button" disabled={cvLoading}
                          title="Curriculum allegato al nominativo in arrivo"
                          onClick={() => void showCv(incoming.sourceCandidateId, incoming.fullName)}
                          style={{ ...buttonStyle, marginLeft: 8, padding: "5px 9px", background: "#e0f2fe", color: "#0369a1" }}>
                          📎 CV
                        </button>
                      )}{performaCvs.some(cv => cv.source_candidate_id === incoming.sourceCandidateId) && cvSummaryButton(incoming.sourceCandidateId)}

                      <div
                        style={{
                          marginTop: 4,
                          color: "#64748b",
                          fontSize: 12,
                          fontWeight: 800,
                        }}
                      >
                        Arrivato{" "}
                        {incoming.receivedAt
                          ? new Date(
                              incoming.receivedAt
                            ).toLocaleString("it-IT", {
                              dateStyle: "medium",
                              timeStyle: "short",
                            })
                          : "—"}
                      </div>
                    </div>

                    {incoming.sourceStatus && (
                      <span
                        style={{
                          padding: "6px 9px",
                          borderRadius: 8,
                          background: "#f0fdfa",
                          color: "#0f766e",
                          border: "1px solid #99f6e4",
                          fontSize: 11,
                          fontWeight: 900,
                        }}
                      >
                        {incoming.sourceStatus}
                      </span>
                    )}
                  </div>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fit,minmax(150px,1fr))",
                      gap: 8,
                      marginTop: 11,
                      fontSize: 12,
                    }}
                  >
                    <div>
                      <div style={labelStyle}>Cellulare</div>
                      <strong>{incoming.phone || "—"}</strong>
                    </div>
                    <div>
                      <div style={labelStyle}>Città / zona</div>
                      <strong>
                        {incoming.operationalZone || "—"}
                      </strong>
                    </div>
                    <div>
                      <div style={labelStyle}>Regione</div>
                      <strong>
                        {incoming.region ||
                          regionFromProvinceCode(incoming.provinceCode) ||
                          incomingRegionsByZone[incoming.operationalZone.trim()] ||
                          "—"}
                      </strong>
                    </div>
                    <div>
                      <div style={labelStyle}>Email</div>
                      <strong
                        style={{ overflowWrap: "anywhere" }}
                      >
                        {incoming.email || "—"}
                      </strong>
                    </div>
                  </div>

                  {incoming.notes.length > 0 && (
                    <div
                      style={{
                        marginTop: 12,
                        display: "grid",
                        gap: 7,
                      }}
                    >
                      <div
                        style={{
                          color: "#0f766e",
                          fontSize: 11,
                          fontWeight: 900,
                        }}
                      >
                        NOTE IMPORTATE ({incoming.notes.length})
                      </div>

                      {incoming.notes.map((note) => (
                        <div
                          key={note.id}
                          style={{
                            padding: "9px 10px",
                            borderRadius: 8,
                            background: "#f8fafc",
                            border: "1px solid #e2e8f0",
                          }}
                        >
                          <div
                            style={{
                              fontSize: 11,
                              fontWeight: 900,
                              color: "#475569",
                            }}
                          >
                            {formatDate(note.noteDate)}
                          </div>
                          <div
                            style={{
                              marginTop: 4,
                              whiteSpace: "pre-wrap",
                              fontSize: 12,
                            }}
                          >
                            {note.noteText}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div
                    style={{
                      display: "flex",
                      gap: 8,
                      flexWrap: "wrap",
                      justifyContent: "flex-end",
                      marginTop: 12,
                    }}
                  >
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void rejectIncomingCandidate(incoming)
                      }
                      style={{
                        ...buttonStyle,
                        background: "#fee2e2",
                        color: "#b91c1c",
                        border: "1px solid #fecaca",
                        opacity: busy ? 0.6 : 1,
                      }}
                    >
                      SCARTA
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void acceptIncomingCandidate(incoming)
                      }
                      style={{
                        ...buttonStyle,
                        background: "#16a34a",
                        color: "white",
                        border: "1px solid #16a34a",
                        opacity: busy ? 0.6 : 1,
                      }}
                    >
                      ACCETTA NOMINATIVO
                    </button>
                  </div>
                </div>
              ))}

              {!hrIncomingCandidates.length && (
                <div
                  style={{
                    padding: 18,
                    borderRadius: 10,
                    background: "#f8fafc",
                    color: "#64748b",
                    textAlign: "center",
                    fontWeight: 800,
                  }}
                >
                  Nessun nuovo nominativo in arrivo da HR.
                </div>
              )}
            </div>

            <div
              style={{
                display: "grid",
                gap: 10,
                alignContent: "start",
              }}
            >
              <div
                style={{
                  padding: "11px 12px",
                  borderRadius: 10,
                  background: "#eff6ff",
                  border: "1px solid #bfdbfe",
                  color: "#1d4ed8",
                  fontSize: 13,
                  fontWeight: 900,
                }}
              >
                IN USCITA ({hrOutgoingPendingCount})
              </div>
            {visibleHrStatusSyncItems.length > 0 && (
              <div
                style={{
                  padding: "10px 12px",
                  borderRadius: 9,
                  background: "#eff6ff",
                  border: "1px solid #bfdbfe",
                  color: "#1d4ed8",
                  fontSize: 12,
                  fontWeight: 900,
                }}
              >
                STATI DA SINCRONIZZARE ({visibleHrStatusSyncItems.length})
              </div>
            )}

            {visibleHrStatusSyncItems.map((item) => {
              const candidate = allCandidates.find(
                (candidate) => candidate.id === item.candidateId
              );
              const previousStyle = getStatusDefinition(
                item.previousStatus
              );
              const nextStyle = getStatusDefinition(item.newStatus);

              return (
                <div
                  key={`status-${item.id}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setContactEditMode(false);
                    setSelectedCandidateId(item.candidateId);
                    setSection("contacts");
                    window.setTimeout(() => {
                      document
                        .getElementById(
                          `recruiting-candidate-${item.candidateId}`
                        )
                        ?.scrollIntoView({
                          behavior: "smooth",
                          block: "center",
                        });
                    }, 80);
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" ||
                      event.key === " "
                    ) {
                      setContactEditMode(false);
                      setSelectedCandidateId(item.candidateId);
                      setSection("contacts");
                    }
                  }}
                  style={{
                    border: `3px solid ${nextStyle.border}`,
                    borderRadius: 11,
                    padding: 13,
                    background: "white",
                    cursor: "pointer",
                    boxShadow:
                      "0 2px 8px rgba(15,23,42,.06)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 10,
                      alignItems: "center",
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <div
                        style={{
                          color: "#2563eb",
                          fontSize: 11,
                          fontWeight: 900,
                          marginBottom: 4,
                        }}
                      >
                        STATO DA SINCRONIZZARE
                      </div>
                      <strong style={{ fontSize: 15 }}>
                        {candidate?.fullName ||
                          "NOMINATIVO NON DISPONIBILE"}
                      </strong>
                      <div
                        style={{
                          marginTop: 4,
                          color: "#64748b",
                          fontSize: 12,
                          fontWeight: 800,
                        }}
                      >
                        {new Date(item.createdAt).toLocaleString("it-IT", {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                        {candidate?.operationalZone
                          ? ` · ${candidate.operationalZone.toLocaleUpperCase(
                              "it"
                            )}`
                          : ""}
                      </div>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 7,
                        flexWrap: "wrap",
                      }}
                    >
                      <span
                        style={{
                          padding: "6px 9px",
                          borderRadius: 8,
                          background: previousStyle.background,
                          color: previousStyle.color,
                          border: `2px solid ${previousStyle.border}`,
                          fontSize: 11,
                          fontWeight: 900,
                        }}
                      >
                        {previousStyle.label}
                      </span>
                      <strong>→</strong>
                      <span
                        style={{
                          padding: "6px 9px",
                          borderRadius: 8,
                          background: nextStyle.background,
                          color: nextStyle.color,
                          border: `2px solid ${nextStyle.border}`,
                          fontSize: 11,
                          fontWeight: 900,
                        }}
                      >
                        {nextStyle.label}
                      </span>
                    </div>
                  </div>

                  <div
                    style={{
                      marginTop: 10,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      flexWrap: "wrap",
                    }}
                  >
                    <div
                      style={{
                        color: "#2563eb",
                        fontSize: 11,
                        fontWeight: 900,
                      }}
                    >
                      CLICCA PER APRIRE LA SCHEDA COMPLETA
                    </div>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={(event) => {
                        event.stopPropagation();
                        void completeHrStatusSync(item);
                      }}
                      onKeyDown={(event) => event.stopPropagation()}
                      style={{
                        ...buttonStyle,
                        padding: "7px 13px",
                        background: "#16a34a",
                        color: "white",
                        borderColor: "#16a34a",
                        opacity: busy ? 0.6 : 1,
                      }}
                    >
                      FATTO
                    </button>
                  </div>
                </div>
              );
            })}

            {hrSyncNotes.length > 0 && (
              <div
                style={{
                  marginTop: visibleHrStatusSyncItems.length ? 6 : 0,
                  padding: "10px 12px",
                  borderRadius: 9,
                  background: "#f5f3ff",
                  border: "1px solid #ddd6fe",
                  color: "#6d28d9",
                  fontSize: 12,
                  fontWeight: 900,
                }}
              >
                NOTE DA SINCRONIZZARE ({hrSyncNotes.length})
              </div>
            )}

            {hrSyncNotes.map((note) => {
              const candidate = allCandidates.find(
                (item) => item.id === note.candidateId
              );
              const statusStyle = candidate
                ? getStatusDefinition(candidate.status)
                : statusPaletteByKey("slate");

              return (
                <div
                  key={note.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setContactEditMode(false);
                    setSelectedCandidateId(note.candidateId);
                    setSection("contacts");
                    window.setTimeout(() => {
                      document
                        .getElementById(
                          `recruiting-candidate-${note.candidateId}`
                        )
                        ?.scrollIntoView({
                          behavior: "smooth",
                          block: "center",
                        });
                    }, 80);
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" ||
                      event.key === " "
                    ) {
                      setContactEditMode(false);
                      setSelectedCandidateId(note.candidateId);
                      setSection("contacts");
                    }
                  }}
                  style={{
                    border: `3px solid ${
                      candidate
                        ? statusStyle.border
                        : "#cbd5e1"
                    }`,
                    borderRadius: 11,
                    padding: 13,
                    background: "white",
                    cursor: "pointer",
                    boxShadow:
                      "0 2px 8px rgba(15,23,42,.06)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 10,
                      alignItems: "center",
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <strong
                        style={{
                          fontSize: 15,
                        }}
                      >
                        {candidate?.fullName ||
                          "NOMINATIVO NON DISPONIBILE"}
                      </strong>
                      <div
                        style={{
                          marginTop: 4,
                          color: "#64748b",
                          fontSize: 12,
                          fontWeight: 800,
                        }}
                      >
                        {formatDate(note.noteDate)}
                        {candidate?.operationalZone
                          ? ` · ${candidate.operationalZone.toLocaleUpperCase(
                              "it"
                            )}`
                          : ""}
                      </div>
                    </div>

                    {candidate && (
                      <span
                        style={{
                          padding: "6px 9px",
                          borderRadius: 8,
                          background: statusStyle.background,
                          color: statusStyle.color,
                          border: `2px solid ${statusStyle.border}`,
                          fontSize: 11,
                          fontWeight: 900,
                        }}
                      >
                        {statusStyle.label}
                      </span>
                    )}
                  </div>

                  <div
                    style={{
                      marginTop: 10,
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    {note.calledByMe && (
                      <strong
                        style={{
                          color: "#6d28d9",
                          marginRight: 6,
                        }}
                      >
                        ALESSIO CEDRONI DICE:
                      </strong>
                    )}
                    {note.noteText}
                  </div>

                  <div
                    style={{
                      marginTop: 10,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      flexWrap: "wrap",
                    }}
                  >
                    <div
                      style={{
                        color: "#2563eb",
                        fontSize: 11,
                        fontWeight: 900,
                      }}
                    >
                      CLICCA PER APRIRE LA SCHEDA COMPLETA
                    </div>

                    <div
                      style={{
                        display: "flex",
                        gap: 8,
                        alignItems: "center",
                        flexWrap: "wrap",
                      }}
                    >
                      <button
                        type="button"
                        onClick={async (event) => {
                          event.stopPropagation();
                          const copied = await copyPlainText(
                            `${formatDate(note.noteDate)} - ALESSIO CEDRONI: - ${note.noteText}`
                          );
                          setMessage(
                            copied
                              ? "Testo della nota copiato."
                              : "Non riesco a copiare il testo della nota."
                          );
                        }}
                        onKeyDown={(event) => event.stopPropagation()}
                        style={{
                          ...buttonStyle,
                          padding: "7px 11px",
                          background: "#2563eb",
                          color: "white",
                        }}
                      >
                        COPIA
                      </button>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={(event) => {
                          event.stopPropagation();
                          void completeHrSyncNote(note);
                        }}
                        onKeyDown={(event) => event.stopPropagation()}
                        style={{
                          ...buttonStyle,
                          padding: "7px 13px",
                          background: "#16a34a",
                          color: "white",
                          borderColor: "#16a34a",
                          opacity: busy ? 0.6 : 1,
                        }}
                      >
                        FATTO
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {!hrSyncNotes.length && !visibleHrStatusSyncItems.length && (
              <div
                style={{
                  padding: 18,
                  borderRadius: 10,
                  background: "#f8fafc",
                  color: "#64748b",
                  textAlign: "center",
                  fontWeight: 800,
                }}
              >
                Nessuna nota o stato da sincronizzare su HR Specialist.
              </div>
            )}
            </div>
          </div>
        </div>
      )}

      {section === "crm_management" && (
        <div style={{ display: "grid", gap: 12 }}>
          <div style={cardStyle}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 12,
                alignItems: "center",
                flexWrap: "wrap",
              }}
            >
              <div>
                <h3 style={{ margin: 0 }}>GESTIONE CRM +ENERGIA</h3>
                <div
                  style={{
                    marginTop: 5,
                    color: "#64748b",
                    fontSize: 13,
                  }}
                >
                  Agenda CRM 17 · sincronizzazione automatica ogni{" "}
                  {crmStatus?.automatic_sync_minutes || 15} minuti
                </div>
              </div>

              <div
                style={{
                  padding: "7px 10px",
                  borderRadius: 999,
                  background:
                    crmStatus?.status === "connected"
                      ? "#dcfce7"
                      : crmStatus?.status === "error"
                      ? "#fee2e2"
                      : "#f1f5f9",
                  color:
                    crmStatus?.status === "connected"
                      ? "#166534"
                      : crmStatus?.status === "error"
                      ? "#b91c1c"
                      : "#475569",
                  fontWeight: 900,
                  fontSize: 12,
                }}
              >
                {crmStatus?.status === "connected"
                  ? "● CRM COLLEGATO"
                  : crmStatus?.status === "error"
                  ? "● ERRORE CONNESSIONE"
                  : crmStatus?.configured
                  ? "○ CRM CONFIGURATO"
                  : "○ CRM NON CONFIGURATO"}
              </div>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns:
                  "repeat(auto-fit,minmax(210px,1fr))",
                gap: 10,
                marginTop: 16,
              }}
            >
              <div>
                <label style={labelStyle}>Username / email CRM</label>
                <input
                  value={crmUsername}
                  onChange={(e) => setCrmUsername(e.target.value)}
                  placeholder={
                    crmStatus?.username_hint
                      ? `Attuale: ${crmStatus.username_hint} · lascia vuoto per mantenerlo`
                      : "Inserisci username/email CRM"
                  }
                  autoComplete="off"
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={labelStyle}>Password CRM</label>
                <div
                  style={{
                    display: "flex",
                    gap: 6,
                  }}
                >
                  <input
                    type={crmShowPassword ? "text" : "password"}
                    value={crmPassword}
                    onChange={(e) => setCrmPassword(e.target.value)}
                    placeholder={
                      crmStatus?.configured
                        ? "Nuova password · lascia vuoto per mantenerla"
                        : "Inserisci password CRM"
                    }
                    autoComplete="new-password"
                    style={{ ...inputStyle, flex: 1 }}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setCrmShowPassword((value) => !value)
                    }
                    style={{
                      ...buttonStyle,
                      background: "#f1f5f9",
                    }}
                  >
                    {crmShowPassword ? "NASCONDI" : "MOSTRA"}
                  </button>
                </div>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                gap: 8,
                flexWrap: "wrap",
                marginTop: 12,
              }}
            >
              <button
                type="button"
                disabled={crmBusy}
                onClick={() => void saveCrmCredentials()}
                style={{
                  ...buttonStyle,
                  background: "#2563eb",
                  color: "white",
                  opacity: crmBusy ? 0.6 : 1,
                }}
              >
                SALVA / AGGIORNA CREDENZIALI
              </button>

              <button
                type="button"
                disabled={crmBusy || !crmStatus?.configured}
                onClick={() => void testCrmConnection()}
                style={{
                  ...buttonStyle,
                  background: "#0f766e",
                  color: "white",
                  opacity:
                    crmBusy || !crmStatus?.configured ? 0.6 : 1,
                }}
              >
                TEST CONNESSIONE CRM
              </button>

              <button
                type="button"
                disabled={crmBusy || !crmStatus?.configured}
                onClick={() => void syncCrmNow()}
                style={{
                  ...buttonStyle,
                  marginLeft: "auto",
                  background: "#16a34a",
                  color: "white",
                  opacity:
                    crmBusy || !crmStatus?.configured ? 0.6 : 1,
                }}
              >
                {crmBusy ? "ATTENDI..." : "↻ SINCRONIZZA ORA"}
              </button>
            </div>

            {crmMessage && (
              <div
                style={{
                  marginTop: 12,
                  padding: "9px 11px",
                  borderRadius: 8,
                  background: "#eff6ff",
                  color: "#1e40af",
                  fontWeight: 800,
                  fontSize: 12,
                }}
              >
                {crmMessage}
              </div>
            )}
          </div>

          <div style={cardStyle}>
            <h3 style={{ marginTop: 0 }}>Stato sincronizzazione</h3>

            <div
              style={{
                display: "grid",
                gridTemplateColumns:
                  "repeat(auto-fit,minmax(190px,1fr))",
                gap: 10,
              }}
            >
              <div>
                <div style={labelStyle}>Ultimo test</div>
                <strong>
                  {crmStatus?.last_test_at
                    ? new Date(
                        crmStatus.last_test_at
                      ).toLocaleString("it-IT")
                    : "—"}
                </strong>
              </div>

              <div>
                <div style={labelStyle}>Ultima sincronizzazione</div>
                <strong>
                  {crmStatus?.last_sync_at
                    ? new Date(
                        crmStatus.last_sync_at
                      ).toLocaleString("it-IT")
                    : "—"}
                </strong>
              </div>

              <div>
                <div style={labelStyle}>
                  Appuntamenti letti nell'ultimo controllo
                </div>
                <strong>
                  {crmStatus?.last_event_count ?? "—"}
                </strong>
              </div>

              <div>
                <div style={labelStyle}>Agenda CRM</div>
                <strong>{crmStatus?.ccodsog || "17"}</strong>
              </div>
            </div>

            {crmStatus?.last_sync_error && (
              <div
                style={{
                  marginTop: 12,
                  padding: 10,
                  borderRadius: 8,
                  background: "#fef2f2",
                  color: "#b91c1c",
                  border: "1px solid #fecaca",
                  fontWeight: 800,
                  fontSize: 12,
                }}
              >
                {crmStatus.last_sync_error}
              </div>
            )}

            <div
              style={{
                marginTop: 14,
                color: "#64748b",
                fontSize: 12,
                lineHeight: 1.5,
              }}
            >
              La sincronizzazione è solo in lettura: la web app legge
              l'Agenda del CRM e non modifica, cancella o cambia lo stato
              degli appuntamenti nel CRM aziendale. Le credenziali non
              vengono salvate nel browser o nel repository GitHub.
            </div>
          </div>
        </div>
      )}

      {activeReminder && (
        <div style={{ position: "fixed", inset: 0, zIndex: 100001, background: "rgba(15,23,42,.65)",
          display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div role="alertdialog" aria-modal="true" aria-label="Promemoria calendario"
            style={{ width: "min(440px,100%)", borderRadius: 16, background: "white", padding: 22,
              boxShadow: "0 25px 70px #0005", display: "grid", gap: 13 }}>
            <strong style={{ fontSize: 20 }}>🔔 Promemoria calendario</strong>
            <div style={{ fontWeight: 800 }}>{EVENT_LABELS[activeReminder.eventType]}</div>
            <div>{activeReminder.eventDate.split("-").reverse().join("/")} · {activeReminder.eventTime}</div>
            {activeReminder.notes && <div style={{ whiteSpace: "pre-wrap" }}>{activeReminder.notes}</div>}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12 }}>
              <button type="button" onClick={() => setSnoozeMinutes(v => Math.max(5, v - 5))}
                style={{ ...buttonStyle, minWidth: 45 }}>−</button>
              <strong>Rimanda di {snoozeMinutes} minuti</strong>
              <button type="button" onClick={() => setSnoozeMinutes(v => Math.min(180, v + 5))}
                style={{ ...buttonStyle, minWidth: 45 }}>+</button>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" style={{ ...buttonStyle, background: "#2563eb", color: "white", fontWeight: 900, padding: 12 }}
                onClick={() => {
                  window.sessionStorage.setItem("ge_calendar_open_date", activeReminder.eventDate);
                  setCalendarMonth(activeReminder.eventDate.slice(0, 7));
                  setCalendarDate(activeReminder.eventDate);
                  setCalendarOriginFilters(["APP", "CRM", "EXTERNAL", "GOOGLE"]);
                  setSection("calendar");
                  setActiveReminder(null);
                }}>📅 APRI</button>
              <button type="button" style={{ ...buttonStyle, flex: 1, background: "#f97316", color: "white" }}
                onClick={() => {
                  snoozedUntilRef.current[activeReminder.id] = Date.now() + snoozeMinutes * 60000;
                  reminderSavedRef.current.snoozed[activeReminder.id] = snoozedUntilRef.current[activeReminder.id];
                  reminderSavedRef.current.dismissed = reminderSavedRef.current.dismissed.filter(id => id !== activeReminder.id);
                  notifiedReminderIdsRef.current.delete(activeReminder.id);
                  saveReminderState();
                  setActiveReminder(null);
                  setReminderRevision(v => v + 1);
                }}>RIMANDA</button>
              <button type="button" style={{ ...buttonStyle, flex: 1 }}
                onClick={() => { setActiveReminder(null); }}>CHIUDI</button>
            </div>
          </div>
        </div>
      )}
      {cvPopup && (
        <div className="recruiting-modal-backdrop" onClick={() => setCvPopup(null)}
          style={{ position: "fixed", inset: 0, zIndex: 99999, display: "flex", justifyContent: "center", alignItems: "center", background: "rgba(15,23,42,.7)", padding: 12 }}>
          <div onClick={event => event.stopPropagation()}
            style={{ width: "min(980px,100%)", height: "min(90vh,900px)", background: "white", borderRadius: 14, display: "flex", flexDirection: "column", overflow: "hidden", boxShadow: "0 24px 80px #0005" }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", padding: 12, borderBottom: "1px solid #cbd5e1" }}>
              <strong style={{ flex: 1 }}>📎 CV · {cvPopup.name}</strong>
              <button type="button" onClick={() => window.open(cvPopup.url, "_blank", "noopener,noreferrer")}
                style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "9px 14px", borderRadius: 10, border: "1px solid #93c5fd", background: "#eff6ff", color: "#1d4ed8", fontWeight: 800, cursor: "pointer" }}>
                ↗ APRI
              </button>
              <button type="button" onClick={async () => {
                try {
                  const url = await getRecruitingPerformaCvUrl(cvPopup.sourceId, true);
                  if (navigator.share) await navigator.share({ title: "Curriculum " + cvPopup.name, url });
                  else { await navigator.clipboard.writeText(url); setMessage("Link CV copiato (valido 5 minuti)."); }
                } catch (error: any) { if (error?.name !== "AbortError") setMessage("Condivisione non riuscita: " + (error?.message || error)); }
              }} style={{ display: "inline-flex", alignItems: "center", gap: 7, padding: "9px 14px", borderRadius: 10, border: "1px solid #86efac", background: "#f0fdf4", color: "#166534", fontWeight: 800, cursor: "pointer" }}>
                ↗ CONDIVIDI
              </button>
              {window.matchMedia("(max-width: 700px)").matches && (
                <>
              <button type="button" aria-label="Riduci zoom" onClick={() => setCvZoom(z => Math.max(1, z - 0.25))}
                style={{ borderRadius: 9, padding: "8px 10px", border: "1px solid #cbd5e1", background: "#f8fafc" }}>−</button>
              <span style={{ fontSize: 12, fontWeight: 700, minWidth: 40, textAlign: "center" }}>{Math.round(cvZoom * 100)}%</span>
              <button type="button" aria-label="Aumenta zoom" onClick={() => setCvZoom(z => Math.min(4, z + 0.25))}
                style={{ borderRadius: 9, padding: "8px 10px", border: "1px solid #cbd5e1", background: "#f8fafc" }}>+</button>
                </>
              )}
              <button type="button" aria-label="Chiudi" onClick={() => setCvPopup(null)}
                style={{ borderRadius: 9, padding: "8px 12px", border: "1px solid #fecaca", background: "#fff1f2", color: "#be123c", fontWeight: 800 }}>✕</button>
            </div>
            <div style={{ flex: 1, minHeight: 0, overflow: "auto", touchAction: "pan-x pan-y", background: "#e2e8f0" }}
              onTouchStart={event => {
                if (event.touches.length !== 2) return;
                const a = event.touches[0], b = event.touches[1];
                cvPinchDistance.current = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
                cvPinchStartZoom.current = cvZoom;
              }}
              onTouchMove={event => {
                if (event.touches.length !== 2 || !cvPinchDistance.current) return;
                const a = event.touches[0], b = event.touches[1];
                const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
                setCvZoom(Math.max(1, Math.min(4, cvPinchStartZoom.current * distance / cvPinchDistance.current)));
              }}
              onTouchEnd={() => { cvPinchDistance.current = null; }}>
              {window.matchMedia("(max-width: 700px)").matches ? <RecruitingCvMobilePreview sourceId={cvPopup.sourceId} zoom={cvZoom} /> : <iframe title={"Curriculum " + cvPopup.name} src={cvPopup.url}
                style={{ display: "block", width: (cvZoom * 100) + "%", height: Math.max(650, 820 * cvZoom), border: 0, transformOrigin: "top left" }} />}
            </div>
          </div>
        </div>
      )}
      {deleteCandidatePromptOpen && selectedCandidate && (
        <div
          className="recruiting-modal-backdrop"
          onClick={() => {
            if (!busy) setDeleteCandidatePromptOpen(false);
          }}
        >
          <div
            className="recruiting-modal"
            onClick={(event) => event.stopPropagation()}
            style={{ width: "min(620px, 100%)" }}
          >
            <h3 style={{ marginTop: 0, marginBottom: 8 }}>
              Elimina {selectedCandidate.fullName}
            </h3>

            <div
              style={{
                color: "#475569",
                lineHeight: 1.55,
                marginBottom: 16,
              }}
            >
              Scegli cosa deve succedere dopo l'eliminazione.
            </div>

            <div style={{ display: "grid", gap: 10 }}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void deleteCandidate(false)}
                style={{
                  ...buttonStyle,
                  padding: "12px 14px",
                  background: "#b91c1c",
                  color: "white",
                  textAlign: "left",
                  opacity: busy ? 0.6 : 1,
                }}
              >
                <div style={{ fontWeight: 950 }}>
                  ELIMINA DEFINITIVAMENTE
                </div>
                <div
                  style={{
                    marginTop: 4,
                    fontSize: 12,
                    fontWeight: 700,
                    opacity: 0.9,
                  }}
                >
                  Il nominativo viene cancellato e non verrà riproposto
                  dalla sincronizzazione HR.
                </div>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => void deleteCandidate(true)}
                style={{
                  ...buttonStyle,
                  padding: "12px 14px",
                  background: "#f59e0b",
                  color: "#111827",
                  textAlign: "left",
                  opacity: busy ? 0.6 : 1,
                }}
              >
                <div style={{ fontWeight: 950 }}>
                  ELIMINA E CONSENTI REIMPORTAZIONE
                </div>
                <div
                  style={{
                    marginTop: 4,
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  Se arriva da Performa/HR, alla prossima sincronizzazione
                  potrà tornare in SALA D'ATTESA come nuovo nominativo.
                </div>
              </button>
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                marginTop: 14,
              }}
            >
              <button
                type="button"
                disabled={busy}
                onClick={() => setDeleteCandidatePromptOpen(false)}
                style={{
                  ...buttonStyle,
                  background: "#e2e8f0",
                  color: "#334155",
                  opacity: busy ? 0.6 : 1,
                }}
              >
                ANNULLA
              </button>
            </div>
          </div>
        </div>
      )}


      {moodNoteEditor&&<div role="dialog" aria-modal="true" aria-label="Commento faccina" style={{position:"fixed",inset:0,zIndex:12000,background:"#0f172a88",display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
        <div style={{background:"white",borderRadius:14,padding:18,width:"100%",maxWidth:650,maxHeight:"85vh",overflowY:"auto",boxSizing:"border-box",color:"#0f172a"}}>
          <h3 style={{marginTop:0}}>Commento faccina · {moodNoteEditor.name}</h3>
          {moodNoteEditor.error&&<p style={{color:"#b91c1c"}}>{moodNoteEditor.error}</p>}
          {moodNoteEditor.loading?<p>Caricamento...</p>:<textarea aria-label="Commento faccina" placeholder="Scrivi o incolla il testo..." value={moodNoteEditor.text} disabled={moodNoteSaving} onChange={e=>setMoodNoteEditor(prev=>prev?{...prev,text:e.target.value}:prev)} style={{width:"100%",minHeight:230,boxSizing:"border-box",padding:12,border:"1px solid #cbd5e1",borderRadius:9,fontSize:15,lineHeight:1.5,resize:"vertical"}}/>}
          <div style={{display:"flex",gap:8,marginTop:12}}>
            <button type="button" disabled={moodNoteSaving||moodNoteEditor.loading||!!moodNoteEditor.error} style={{...buttonStyle,background:"#166534",color:"white"}} onClick={()=>void saveMoodNote()}>SALVA</button>
            <button type="button" disabled={moodNoteSaving} style={buttonStyle} onClick={()=>{if(moodNoteEditor.text===moodNoteEditor.original||window.confirm("Chiudere senza salvare le modifiche?"))setMoodNoteEditor(null);}}>CHIUDI</button>
          </div>
        </div>
      </div>}
      {noteSummaryEditor&&<div role="dialog" aria-label="Riassunto nota" style={{position:"fixed",inset:0,zIndex:11000,background:"#0f172a88",display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
        <div style={{background:"white",borderRadius:14,padding:18,width:"100%",maxWidth:650,maxHeight:"85vh",overflowY:"auto",boxSizing:"border-box",color:"#0f172a"}}>
          <h3 style={{marginTop:0}}>Riassunto nota</h3>
          {noteSummaryEditor.loading?<p>Caricamento...</p>:noteSummaryEditor.error?<p style={{color:"#b91c1c"}}>{noteSummaryEditor.error}</p>:<textarea aria-label="Testo riassunto nota" placeholder="Incolla qui il riassunto generato da ChatGPT..." value={noteSummaryEditor.text} disabled={noteSummarySaving} onChange={e=>setNoteSummaryEditor(prev=>prev?{...prev,text:e.target.value}:prev)} style={{width:"100%",minHeight:230,boxSizing:"border-box",padding:12,border:"1px solid #cbd5e1",borderRadius:9,fontSize:15,lineHeight:1.5,resize:"vertical"}}/>}
          <div style={{display:"flex",flexWrap:"wrap",gap:8,marginTop:12}}>
            <button type="button" disabled={noteSummarySaving||noteSummaryEditor.loading||!!noteSummaryEditor.error} style={{...buttonStyle,background:"#166534",color:"white"}} onClick={()=>void saveNoteSummary()}>SALVA</button>
            <button type="button" disabled={!noteSummaryEditor.text.trim()} style={buttonStyle} onClick={async()=>{const copied=await copyPlainText(noteSummaryEditor.text);setMessage(copied?"Riassunto nota copiato.":"Impossibile copiare il riassunto.");}}>COPIA</button>
            <button type="button" disabled={noteSummarySaving} style={buttonStyle} onClick={()=>{if(noteSummaryEditor.text===noteSummaryEditor.original||window.confirm("Chiudere senza salvare le modifiche?"))setNoteSummaryEditor(null);}}>CHIUDI</button>
          </div>
        </div>
      </div>}
      {cvSummaryEditor&&<div role="dialog" aria-label="Riassunto CV" style={{position:"fixed",inset:0,zIndex:10000,background:"#0f172a88",display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
                        <div style={{background:"white",borderRadius:14,padding:18,width:"100%",maxWidth:650,maxHeight:"85vh",overflowY:"auto",boxSizing:"border-box",color:"#0f172a"}}>
                          <h3 style={{marginTop:0}}>Riassunto CV · {allCandidates.find(candidate=>candidate.id===cvSummaryEditor.id)?.fullName||""}</h3>
                          {cvSummaryEditor.loading?<p>Caricamento...</p>:cvSummaryEditor.error?<p style={{color:"#b91c1c"}}>{cvSummaryEditor.error}</p>:<textarea aria-label="Testo riassunto CV" placeholder="Incolla qui il riassunto generato da ChatGPT..." value={cvSummaryEditor.text} disabled={cvSummarySaving} onChange={e=>setCvSummaryEditor(prev=>prev?{...prev,text:e.target.value}:prev)} style={{width:"100%",minHeight:230,boxSizing:"border-box",padding:12,border:"1px solid #cbd5e1",borderRadius:9,fontSize:15,lineHeight:1.5,resize:"vertical"}}/>}
                          <div style={{display:"flex",flexWrap:"wrap",gap:8,marginTop:12}}>
                            <button type="button" disabled={cvSummarySaving||cvSummaryEditor.loading||!!cvSummaryEditor.error} style={{...buttonStyle,background:"#166534",color:"white"}} onClick={()=>void saveCvSummary()}>SALVA</button>
                            <button type="button" disabled={cvSummarySaving} style={buttonStyle} onClick={()=>{if(cvSummaryEditor.text===cvSummaryEditor.original||window.confirm("Chiudere senza salvare le modifiche?"))setCvSummaryEditor(null);}}>CHIUDI</button>
                          </div>
                        </div>
                      </div>}
      {section === "management" && <RecruitingManagement />}
    </div>
  );
}
