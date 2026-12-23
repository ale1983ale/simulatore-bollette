import React, { useEffect, useMemo, useState } from "react";
import jsPDF from "jspdf";
import { supabase } from "./supabase";
import { ensureAdminSession } from "./adminSecurity";
import { ensureAgentSession } from "./agentSecurity";

type OfferType = "STANDARD" | "UNICA" | "SPECIAL";
type CommodityType = "Energia" | "Gas";

export type ProvvigioniPrefill = {
  commodity: CommodityType;
  annualConsumption: number;
  offer: OfferType;
  bonusFissoLuce?: boolean;
  requestId?: number;
};

type CommissionTier = {
  label: string;
  min: number;
  max: number;
  gettone: number;
  premioRid: number;
  ricorrente: number;
  gettoneUnica: number;
  gettoneSpecial: number;
  ricorrenteUnicaSpecial: number;
};

const ENERGY_TIERS: CommissionTier[] = [
  { label: "Da 0 a 3.000 kWh/anno", min: 0, max: 3000, gettone: 30, premioRid: 5, ricorrente: 2.5, gettoneUnica: 21, gettoneSpecial: 15, ricorrenteUnicaSpecial: 1.5 },
  { label: "Da 3.001 a 5.000", min: 3001, max: 5000, gettone: 40, premioRid: 5, ricorrente: 2.5, gettoneUnica: 28, gettoneSpecial: 20, ricorrenteUnicaSpecial: 1.5 },
  { label: "Da 5.001 a 10.000", min: 5001, max: 10000, gettone: 65, premioRid: 10, ricorrente: 4, gettoneUnica: 45.5, gettoneSpecial: 32.5, ricorrenteUnicaSpecial: 2.5 },
  { label: "Da 10.001 a 15.000", min: 10001, max: 15000, gettone: 100, premioRid: 15, ricorrente: 4, gettoneUnica: 70, gettoneSpecial: 50, ricorrenteUnicaSpecial: 2.5 },
  { label: "Da 15.001 a 20.000", min: 15001, max: 20000, gettone: 130, premioRid: 15, ricorrente: 4, gettoneUnica: 91, gettoneSpecial: 65, ricorrenteUnicaSpecial: 2.5 },
  { label: "Da 20.001 a 50.000", min: 20001, max: 50000, gettone: 175, premioRid: 20, ricorrente: 5.5, gettoneUnica: 122.5, gettoneSpecial: 87.5, ricorrenteUnicaSpecial: 3.5 },
  { label: "Da 50.001 a 80.000", min: 50001, max: 80000, gettone: 220, premioRid: 25, ricorrente: 5.5, gettoneUnica: 154, gettoneSpecial: 110, ricorrenteUnicaSpecial: 3.5 },
  { label: "Da 80.001 a 150.000", min: 80001, max: 150000, gettone: 270, premioRid: 25, ricorrente: 7, gettoneUnica: 189, gettoneSpecial: 135, ricorrenteUnicaSpecial: 5 },
  { label: "Da 150.001 a 200.000", min: 150001, max: 200000, gettone: 330, premioRid: 25, ricorrente: 7, gettoneUnica: 231, gettoneSpecial: 165, ricorrenteUnicaSpecial: 6 },
  { label: "Da 200.001 a 350.000", min: 200001, max: 350000, gettone: 420, premioRid: 25, ricorrente: 8.5, gettoneUnica: 294, gettoneSpecial: 210, ricorrenteUnicaSpecial: 6 },
  { label: "Da 350.001 a 550.000", min: 350001, max: 550000, gettone: 580, premioRid: 35, ricorrente: 10, gettoneUnica: 406, gettoneSpecial: 290, ricorrenteUnicaSpecial: 7 },
  { label: "Da 550.001 a 900.000", min: 550001, max: 900000, gettone: 800, premioRid: 35, ricorrente: 15, gettoneUnica: 560, gettoneSpecial: 400, ricorrenteUnicaSpecial: 10 },
  { label: "Da 990.001 a 1.400.000", min: 990001, max: 1400000, gettone: 1200, premioRid: 50, ricorrente: 15, gettoneUnica: 840, gettoneSpecial: 600, ricorrenteUnicaSpecial: 10 },
  { label: "Da 1.400.001 a 2.000.000", min: 1400001, max: 2000000, gettone: 2000, premioRid: 50, ricorrente: 15, gettoneUnica: 1400, gettoneSpecial: 1000, ricorrenteUnicaSpecial: 10 },
];

const GAS_TIERS: CommissionTier[] = [
  { label: "Fino a 2.000 Smc/anno", min: 0, max: 2000, gettone: 60, premioRid: 10, ricorrente: 3.5, gettoneUnica: 35, gettoneSpecial: 35, ricorrenteUnicaSpecial: 1.5 },
  { label: "Da 2.001 a 5.000", min: 2001, max: 5000, gettone: 60, premioRid: 10, ricorrente: 5, gettoneUnica: 35, gettoneSpecial: 35, ricorrenteUnicaSpecial: 2.5 },
  { label: "Da 5.001 a 15.000", min: 5001, max: 15000, gettone: 95, premioRid: 20, ricorrente: 6, gettoneUnica: 50, gettoneSpecial: 50, ricorrenteUnicaSpecial: 3 },
  { label: "Da 15.001 a 50.000", min: 15001, max: 50000, gettone: 140, premioRid: 35, ricorrente: 8, gettoneUnica: 75, gettoneSpecial: 75, ricorrenteUnicaSpecial: 4 },
  { label: "Da 50.001 a 80.000", min: 50001, max: 80000, gettone: 220, premioRid: 40, ricorrente: 10, gettoneUnica: 100, gettoneSpecial: 100, ricorrenteUnicaSpecial: 7 },
  { label: "Oltre 80.001", min: 80001, max: Number.POSITIVE_INFINITY, gettone: 300, premioRid: 40, ricorrente: 10, gettoneUnica: 150, gettoneSpecial: 150, ricorrenteUnicaSpecial: 10 },
];

const formatMoney = (value: number) => {
  const safeValue = Number.isFinite(value) ? value : 0;
  const needsDecimals = !Number.isInteger(safeValue);

  return `€${safeValue.toLocaleString("it-IT", {
    minimumFractionDigits: needsDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
};

const getTierForConsumption = (commodity: CommodityType, annualConsumption: number) => {
  const tiers = commodity === "Energia" ? ENERGY_TIERS : GAS_TIERS;

  if (commodity === "Energia" && annualConsumption >= 900001 && annualConsumption <= 990000) {
    return { tier: null, missing: true };
  }

  const tier = tiers.find((item) => {
    if (item.max === Number.POSITIVE_INFINITY) return annualConsumption >= item.min;
    return annualConsumption >= item.min && annualConsumption <= item.max;
  });

  return { tier: tier ?? null, missing: false };
};

const monthlyEnergyMaintenance = [
  {
    title: "Clienti con consumi INFERIORI a 41.000 kWh/mese",
    values: { STANDARD: 2.49, UNICA: 1.74, SPECIAL: 1.24 },
  },
  {
    title: "Clienti con consumi SUPERIORI a 41.000 kWh/mese",
    values: { STANDARD: 2.21, UNICA: 1.46, SPECIAL: 0.96 },
  },
];

const gasMaintenance = {
  STANDARD: 0.01,
  UNICA: 0.0075,
  SPECIAL: 0.0075,
};

const gasPortfolioBonus = [
  { range: "70.000–120.000 Smc", value: 200 },
  { range: "120.001–170.000", value: 400 },
  { range: "170.001–230.000", value: 600 },
  { range: "230.001–280.000", value: 850 },
  { range: "280.001–330.000", value: 1100 },
  { range: "oltre 330.001", value: 1400 },
];

const energyPortfolioBonus = [
  { range: "2–3 GWh", value: 400 },
  { range: "3–4 GWh", value: 800 },
  { range: "4–5 GWh", value: 1200 },
  { range: "5–6 GWh", value: 1600 },
  { range: "6–7 GWh", value: 2000 },
  { range: "7–8 GWh", value: 2400 },
  { range: "8–9 GWh", value: 2800 },
  { range: "9–10 GWh", value: 3200 },
  { range: "oltre 10 GWh", value: 3600 },
];

const energyPortfolioThresholds = [
  { threshold: 2000000, value: 400 },
  { threshold: 3000000, value: 800 },
  { threshold: 4000000, value: 1200 },
  { threshold: 5000000, value: 1600 },
  { threshold: 6000000, value: 2000 },
  { threshold: 7000000, value: 2400 },
  { threshold: 8000000, value: 2800 },
  { threshold: 9000000, value: 3200 },
  { threshold: 10000000, value: 3600 },
];

const gasPortfolioThresholds = [
  { threshold: 70000, value: 200 },
  { threshold: 120001, value: 400 },
  { threshold: 170001, value: 600 },
  { threshold: 230001, value: 850 },
  { threshold: 280001, value: 1100 },
  { threshold: 330001, value: 1400 },
];

const productionLights = [
  { amount: 200, alternatives: [{ count: 4, consumption: 40000 }, { count: 2, consumption: 100000 }] },
  { amount: 450, alternatives: [{ count: 8, consumption: 70000 }, { count: 5, consumption: 200000 }] },
  { amount: 750, alternatives: [{ count: 10, consumption: 100000 }, { count: 6, consumption: 300000 }] },
  { amount: 1100, alternatives: [{ count: 15, consumption: 150000 }, { count: 8, consumption: 400000 }] },
  { amount: 1500, alternatives: [{ count: 20, consumption: 200000 }, { count: 10, consumption: 500000 }] },
];

const PRODUCTION_TOLERANCE = 0.10;
const productionThreshold = (consumption: number) => Math.round(consumption * (1 - PRODUCTION_TOLERANCE));
const PRODUCTION_EXTRA_CONSUMPTION_PERCENT = 20;
const productionBonus = (count: number, consumption: number) =>
  [...productionLights].reverse().find(rule => {
    const ordinary = rule.alternatives.some(alt =>
      count >= alt.count && consumption >= productionThreshold(alt.consumption)
    );
    // One fewer contract only on the alternative with the lowest contract count.
    // The 20% uplift uses the original consumption threshold, not the reduced one.
    const minCount = Math.min(...rule.alternatives.map(alt => alt.count));
    const extraConsumption = rule.alternatives.some(alt =>
      alt.count === minCount &&
      count >= Math.max(1, alt.count - 1) &&
      consumption >= Math.ceil(alt.consumption * (100 + PRODUCTION_EXTRA_CONSUMPTION_PERCENT) / 100)
    );
    return ordinary || extraConsumption;
  })?.amount ?? 0;

type CustomerType = "DOMESTICO" | "BUSINESS";
type ProductionEntry = {
  id: number;
  commodity: CommodityType;
  offer: OfferType;
  customer: CustomerType;
  consumption: number;
  quantity: number;
  fixedBonus: boolean;
  gettone: number;
  rid: number;
  recurring: number;
};

const productionGroups = (entries: ProductionEntry[]) => {
  const groups = [
    { label: "LUCE BUSINESS", commodity: "Energia", customer: "BUSINESS", color: "#9a3412", fill: "#fff7ed", border: "#fdba74" },
    { label: "LUCE DOMESTICO", commodity: "Energia", customer: "DOMESTICO", color: "#92400e", fill: "#fffbeb", border: "#fcd34d" },
    { label: "GAS BUSINESS", commodity: "Gas", customer: "BUSINESS", color: "#1d4ed8", fill: "#eff6ff", border: "#93c5fd" },
    { label: "GAS DOMESTICO", commodity: "Gas", customer: "DOMESTICO", color: "#155e75", fill: "#ecfeff", border: "#67e8f9" },
  ] as const;
  return groups.map(group => {
    const rows = entries.filter(entry => entry.commodity === group.commodity && entry.customer === group.customer);
    return { ...group, entries: rows, count: rows.reduce((total, entry) => total + entry.quantity, 0) };
  }).filter(group => group.entries.length > 0);
};

type SavedProductionSimulation = {
  id: string;
  name: string;
  updated_at: string;
  contract_count: number;
};
type OpenedProductionSimulation = SavedProductionSimulation & { entries: ProductionEntry[] };

async function productionSimulationRpc<T>(action: "list" | "open" | "save", params: Record<string, unknown> = {}): Promise<T> {
  const admin = localStorage.getItem("admin_session") ? await ensureAdminSession() : null;
  const agent = admin ? null : await ensureAgentSession();
  const token = admin?.token || agent?.token;
  if (!token) throw new Error("Sessione non valida. Effettua nuovamente l'accesso.");
  const { data, error } = await supabase.rpc("production_commission_simulation", {
    p_session_token: token,
    p_kind: admin ? "admin" : "agent",
    p_action: action,
    ...params,
  });
  if (error) throw new Error(error.message);
  return data as T;
}

type ProductionPdfTotals = {
  count: number; gettone: number; rid: number; bonus: number; total: number;
  recurring: number; maintenance: number; businessCount: number; businessConsumption: number;
  energy: number; gas: number;
};

function buildProductionPdf(entries: ProductionEntry[], totals: ProductionPdfTotals, date = new Date()) {
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const w = 210, h = 297, margin = 14, width = w - margin * 2;
  const navy = "#173454", orange = "#f97316", slate = "#475569", ink = "#0f172a";
  const number = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 });
  const money = (n: number) => {
    const [whole, cents] = n.toFixed(2).split(".");
    return "€ " + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "," + cents;
  };
  const dateLabel = date.toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" });
  const text = (value: string, x: number, y: number, size = 10, color = ink, bold = false, align: "left" | "right" | "center" = "left", maxWidth?: number) => {
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(size);
    if (maxWidth && pdf.getTextWidth(value) > maxWidth) {
      pdf.setFontSize(Math.max(5, size * maxWidth / pdf.getTextWidth(value)));
    }
    pdf.setTextColor(color);
    pdf.text(value, x, y, { align });
  };
  const rect = (x: number, y: number, rw: number, rh: number, fill: string, border?: string) => {
    pdf.setFillColor(fill);
    if (border) pdf.setDrawColor(border);
    pdf.roundedRect(x, y, rw, rh, 2.4, 2.4, border ? "FD" : "F");
  };

  const header = (continuation = false) => {
    pdf.setFillColor(navy);
    pdf.rect(0, 0, w, continuation ? 27 : 36, "F");
    pdf.setFillColor(orange);
    pdf.rect(0, 0, 4, continuation ? 27 : 36, "F");
    text("+ENERGIA", margin, 10, 12, "#ffffff", true);
    text(dateLabel, w - margin, 10, 9, "#e2e8f0", false, "right");
    text(continuation ? "SIMULAZIONE PRODUZIONE - DETTAGLIO" : "SIMULAZIONE PRODUZIONE", margin, 21, continuation ? 17 : 20, "#ffffff", true);
    if (!continuation) text("Mandato agenti | Riepilogo provvigioni mensili", margin, 29, 10, "#e2e8f0");
  };
  header();

  const heroW = (width - 4) / 2;
  [
    { label: "TOTALE ALLA FIRMA + PREMIO", value: money(totals.total), fill: "#fff7ed", stroke: "#fdba74", color: "#9a3412" },
    { label: "TOTALE MENSILE STIMATO", value: money(totals.recurring + totals.maintenance), fill: "#eff6ff", stroke: "#93c5fd", color: "#1d4ed8" },
  ].forEach((item, index) => {
    const x = margin + index * (heroW + 4);
    rect(x, 42, heroW, 24, item.fill, item.stroke);
    text(item.label, x + 5, 49.5, 9, item.color, true);
    text(item.value, x + 5, 61, 21, item.color, true, "left", heroW - 10);
  });

  const cards = [
    ["CONTRATTI", number(totals.count)], ["GETTONI", money(totals.gettone)], ["PREMIO RID", money(totals.rid)],
    ["PREMIO PRODUZIONE", money(totals.bonus)], ["RICORRENTE MENSILE", money(totals.recurring)], ["MANTENIMENTO STIMATO", money(totals.maintenance)],
  ];
  const cardW = (width - 8) / 3;
  cards.forEach(([label, amount], index) => {
    const x = margin + (index % 3) * (cardW + 4), y = 71 + Math.floor(index / 3) * 19;
    rect(x, y, cardW, 16, "#f8fafc", "#e2e8f0");
    text(label, x + 3, y + 5, 7.5, slate, true, "left", cardW - 6);
    text(amount, x + 3, y + 12, 12.5, index === 3 && totals.bonus > 0 ? "#15803d" : ink, true, "left", cardW - 6);
  });

  rect(margin, 110, width, 17, "#fffbeb", "#fcd34d");
  text(`BUSINESS LUCE: ${number(totals.businessCount)} contratti | ${number(totals.businessConsumption)} kWh/anno`, margin + 4, 117, 10, "#92400e", true, "left", width - 8);
  text(`Totale luce: ${number(totals.energy)} kWh/anno    |    Totale gas: ${number(totals.gas)} Smc/anno`, margin + 4, 123, 8.5, "#92400e", false, "left", width - 8);

  text("DETTAGLIO CONTRATTI", margin, 135, 11, navy, true);
  const groupHeader = (group: ReturnType<typeof productionGroups>[number], y: number, continuation = false) => {
    rect(margin, y, width, 8, group.fill, group.border);
    text(group.label + (continuation ? " - SEGUE" : ""), margin + 4, y + 6, 10, group.color, true);
    text(`${number(group.count)} ${group.count === 1 ? "contratto" : "contratti"}`, w - margin - 4, y + 6, 9, group.color, true, "right");
    const top = y + 8;
    rect(margin, top, width, 9, navy);
    text("Q.TÀ", 18, top + 6.4, 8, "#ffffff", true);
    text("OFFERTA", 34, top + 6.4, 8, "#ffffff", true);
    text("BONUS", 81, top + 6.4, 8, "#ffffff", true);
    text("CONSUMO ANNUO", 148, top + 4.2, 7.5, "#ffffff", true, "right");
    text("per contratto", 148, top + 7.6, 6.8, "#e2e8f0", false, "right");
    text("ALLA FIRMA", 171, top + 6.4, 7.5, "#ffffff", true, "right");
    text("RICORR./MESE", 192, top + 6.4, 7.0, "#ffffff", true, "right");
    return top + 9;
  };
  let y = 139;
  const rowHeight = 10.5;
  const pageBottom = h - 18;
  productionGroups(entries).forEach(group => {
    if (y + 17 + rowHeight > pageBottom) {
      pdf.addPage();
      header(true);
      y = 33;
    }
    y = groupHeader(group, y);
    group.entries.forEach((entry, index) => {
      if (y + rowHeight > pageBottom) {
        pdf.addPage();
        header(true);
        y = groupHeader(group, 33, true);
      }
      pdf.setFillColor(index % 2 === 0 ? group.fill : "#ffffff");
      pdf.rect(margin, y, width, rowHeight, "F");
      text(number(entry.quantity), 18, y + 6.8, 9, ink, true);
      text(entry.offer, 34, y + 6.8, 9, ink, true);
      if (entry.fixedBonus) text("Prezzo fisso", 81, y + 6.8, 8, group.color);
      text(number(entry.consumption), 148, y + 4.7, 9, ink, true, "right", 35);
      text(entry.commodity === "Energia" ? "kWh/anno" : "Smc/anno", 148, y + 9.1, 7, slate, false, "right");
      text(money((entry.gettone + entry.rid) * entry.quantity), 171, y + 6.8, 9, ink, true, "right", 22);
      text(money(entry.recurring * entry.quantity), 192, y + 6.8, 9, ink, false, "right", 20);
      pdf.setDrawColor(group.border);
      pdf.setLineWidth(0.18);
      pdf.line(margin, y + rowHeight, w - margin, y + rowHeight);
      pdf.line(margin, y, margin, y + rowHeight);
      pdf.line(w - margin, y, w - margin, y + rowHeight);
      y += rowHeight;
    });
    y += 4;
  });

  const pages = pdf.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);
    pdf.setDrawColor("#e2e8f0");
    pdf.line(margin, h - 14, w - margin, h - 14);
    text("Simulazione indicativa - non costituisce rendiconto provvigionale.", margin, h - 8, 8, slate);
    text(`${i} / ${pages}`, w - margin, h - 8, 8, slate, false, "right");
  }
  return pdf;
}

async function downloadProductionPdf(pdf: jsPDF, filename: string) {
  const bridge = (window as any).AndroidFiles;
  if (typeof bridge?.savePdf === "function") {
    bridge.savePdf(pdf.output("datauristring").split(",")[1], filename);
    return;
  }
  if (/Android/i.test(navigator.userAgent) && typeof navigator.share === "function") {
    const file = new File([pdf.output("blob")], filename, { type: "application/pdf" });
    if (!navigator.canShare || navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
  }
  pdf.save(filename);
}

export default function Provvigioni({
  prefill,
  onPrefillConsumed,
}: {
  prefill?: ProvvigioniPrefill | null;
  onPrefillConsumed?: () => void;
}) {
  const [commodity, setCommodity] = useState<CommodityType>("Energia");
  const [annualConsumption, setAnnualConsumption] = useState<number | string>(0);
  const [offer, setOffer] = useState<OfferType>("STANDARD");
  const [manualTierSelection, setManualTierSelection] = useState<{ commodity: CommodityType; tier: CommissionTier } | null>(null);
  const [bonusFissoLuce, setBonusFissoLuce] = useState(false);
  const [longSimulationOpen, setLongSimulationOpen] = useState(false);
  const [longMonths, setLongMonths] = useState(1);
  const [includePortfolioBonus, setIncludePortfolioBonus] = useState(false);
  const [productionMode, setProductionMode] = useState(false);
  const [productionEntries, setProductionEntries] = useState<ProductionEntry[]>([]);
  const [productionOpen, setProductionOpen] = useState(false);
  const [customerType, setCustomerType] = useState<CustomerType | "">("");
  const [quantity, setQuantity] = useState<number | string>(1);
  const [productionError, setProductionError] = useState("");
  const [productionPdfBusy, setProductionPdfBusy] = useState(false);
  const [productionPdfError, setProductionPdfError] = useState("");
  const [savedSimulation, setSavedSimulation] = useState<SavedProductionSimulation | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState("");
  const [saveNameOpen, setSaveNameOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [savedPickerOpen, setSavedPickerOpen] = useState(false);
  const [savedPickerBusy, setSavedPickerBusy] = useState(false);
  const [savedPickerError, setSavedPickerError] = useState("");
  const [savedList, setSavedList] = useState<SavedProductionSimulation[]>([]);
  const nextProductionId = React.useRef(0);

  const consumptionValue = annualConsumption === "" ? null : Number(annualConsumption);
  const safeConsumption = consumptionValue !== null && Number.isFinite(consumptionValue) ? consumptionValue : 0;
  const hasRealConsumption = consumptionValue !== null && Number.isFinite(consumptionValue) && consumptionValue > 0;
  const hasManualTierSelection = manualTierSelection?.commodity === commodity;

  const tierInfo = useMemo(() => {
    if (consumptionValue === null || !Number.isFinite(consumptionValue) || consumptionValue <= 0) {
      return { tier: null, missing: false };
    }
    return getTierForConsumption(commodity, safeConsumption);
  }, [commodity, consumptionValue, safeConsumption]);

  const activeTierInfo = !productionMode && manualTierSelection?.commodity === commodity
    ? { tier: manualTierSelection.tier, missing: false }
    : tierInfo;

  const result = useMemo(() => {
    if ((!hasRealConsumption && !hasManualTierSelection) || !Number.isFinite(consumptionValue ?? 0)) {
      return {
        fascia: "Inserisci un consumo annuo",
        gettone: null,
        premioRid: null,
        ricorrente: null,
        gettoneLabel: offer === "UNICA" ? "Gettone Unica" : offer === "SPECIAL" ? "Gettone Special" : "Gettone",
        recurringLabel: offer === "UNICA" || offer === "SPECIAL" ? "Ricorrente Unica/Special" : "Ricorrente mensile",
      };
    }

    if (commodity === "Energia") {
      if (activeTierInfo.missing || !activeTierInfo.tier) {
        return {
          fascia: "Fascia non presente nella tabella provvigionale originale",
          gettone: null,
          premioRid: null,
          ricorrente: null,
          gettoneLabel: "Gettone",
          recurringLabel: "Ricorrente mensile",
        };
      }

      const tier = activeTierInfo.tier as CommissionTier;
      const gettoneValue =
        offer === "STANDARD"
          ? tier.gettone
          : offer === "UNICA"
            ? tier.gettoneUnica
            : tier.gettoneSpecial;

      const recurringValue =
        offer === "STANDARD" ? tier.ricorrente : tier.ricorrenteUnicaSpecial;

      return {
        fascia: tier.label,
        gettone: gettoneValue,
        premioRid: tier.premioRid,
        ricorrente: recurringValue,
        gettoneLabel: offer === "UNICA" ? "Gettone Unica" : offer === "SPECIAL" ? "Gettone Special" : "Gettone",
        recurringLabel: offer === "UNICA" || offer === "SPECIAL" ? "Ricorrente Unica/Special" : "Ricorrente mensile",
      };
    }

    if (activeTierInfo.missing || !activeTierInfo.tier) {
      return {
        fascia: "Fascia non presente nella tabella provvigionale originale",
        gettone: null,
        premioRid: null,
        ricorrente: null,
        gettoneLabel: "Gettone",
        recurringLabel: "Ricorrente mensile",
      };
    }

    const tier = activeTierInfo.tier as CommissionTier;
    const gettoneValue =
      offer === "STANDARD"
        ? tier.gettone
        : offer === "UNICA"
          ? tier.gettoneUnica
          : tier.gettoneSpecial;

    const recurringValue =
      offer === "STANDARD" ? tier.ricorrente : tier.ricorrenteUnicaSpecial;

    return {
      fascia: tier.label,
      gettone: gettoneValue,
      premioRid: tier.premioRid,
      ricorrente: recurringValue,
      gettoneLabel: offer === "UNICA" ? "Gettone Unica" : offer === "SPECIAL" ? "Gettone Special" : "Gettone",
      recurringLabel: offer === "UNICA" || offer === "SPECIAL" ? "Ricorrente Unica/Special" : "Ricorrente mensile",
    };
  }, [commodity, offer, activeTierInfo, consumptionValue]);

  const bonusFissoLuceCard =
    commodity === "Energia" && bonusFissoLuce && (!productionMode || customerType === "DOMESTICO") && hasRealConsumption && safeConsumption <= 10000
      ? {
          title: "BONUS PREZZO FISSO LUCE DOMESTICO",
          gettone: 100,
          premioRid: 5,
          ricorrente: 2.5,
        }
      : null;

  const productionTotals = useMemo(() => {
    const totals = productionEntries.reduce((acc, entry) => {
      acc.count += entry.quantity;
      acc.gettone += entry.gettone * entry.quantity;
      acc.rid += entry.rid * entry.quantity;
      acc.recurring += entry.recurring * entry.quantity;
      const monthly = entry.consumption / 12;
      const maintenance = entry.commodity === "Energia"
        ? monthly / 1000 * monthlyEnergyMaintenance[monthly <= 41000 ? 0 : 1].values[entry.offer]
        : monthly * gasMaintenance[entry.offer];
      acc.maintenance += maintenance * entry.quantity;
      if (entry.commodity === "Energia") {
        acc.energy += entry.consumption * entry.quantity;
        if (entry.customer === "BUSINESS") {
          acc.businessCount += entry.quantity;
          acc.businessConsumption += entry.consumption * entry.quantity;
        }
      } else {
        acc.gas += entry.consumption * entry.quantity;
      }
      return acc;
    }, { count: 0, gettone: 0, rid: 0, recurring: 0, maintenance: 0, energy: 0, gas: 0, businessCount: 0, businessConsumption: 0 });
    const bonus = productionBonus(totals.businessCount, totals.businessConsumption);
    return { ...totals, bonus, signature: totals.gettone + totals.rid, total: totals.gettone + totals.rid + bonus };
  }, [productionEntries]);

  const isProductionDirty = productionEntries.length > 0 && JSON.stringify(productionEntries) !== savedSnapshot;

  const startSaveSimulation = () => {
    setSaveName(savedSimulation?.name || `Simulazione ${new Date().toLocaleDateString("it-IT")}`);
    setSaveError("");
    setSaveMessage("");
    setSaveNameOpen(true);
  };

  const saveProductionSimulation = async () => {
    const name = saveName.trim();
    if (saveBusy || !productionEntries.length) return;
    if (!name || name.length > 120) {
      setSaveError("Inserisci un nome da 1 a 120 caratteri.");
      return;
    }
    const current = savedSimulation && savedSimulation.name.toLocaleLowerCase("it") === name.toLocaleLowerCase("it") ? savedSimulation : null;
    if (current && !window.confirm(`Aggiornare la simulazione salvata "${current.name}"?`)) return;
    setSaveBusy(true);
    setSaveError("");
    const entries = productionEntries;
    try {
      const result = await productionSimulationRpc<SavedProductionSimulation>("save", {
        p_name: name,
        p_entries: entries,
        p_id: current?.id ?? null,
        p_expected_updated_at: current?.updated_at ?? null,
      });
      setSavedSimulation(result);
      setSavedSnapshot(JSON.stringify(entries));
      setSaveNameOpen(false);
      setSaveMessage(`Simulazione salvata: ${result.name}`);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Impossibile salvare la simulazione.");
    } finally {
      setSaveBusy(false);
    }
  };

  const loadSavedList = async () => {
    setSavedPickerOpen(true);
    setSavedPickerBusy(true);
    setSavedPickerError("");
    try {
      const result = await productionSimulationRpc<SavedProductionSimulation[]>("list");
      setSavedList(Array.isArray(result) ? result : []);
    } catch (error) {
      setSavedList([]);
      setSavedPickerError(error instanceof Error ? error.message : "Impossibile caricare le simulazioni.");
    } finally {
      setSavedPickerBusy(false);
    }
  };

  const openSavedSimulation = async (item: SavedProductionSimulation) => {
    if (savedPickerBusy) return;
    if (isProductionDirty && !window.confirm("Aprire una simulazione salvata? Le modifiche non salvate della simulazione corrente andranno perse.")) return;
    setSavedPickerBusy(true);
    setSavedPickerError("");
    try {
      const result = await productionSimulationRpc<OpenedProductionSimulation>("open", { p_id: item.id });
      if (!Array.isArray(result.entries) || !result.entries.length) throw new Error("Simulazione priva di configurazioni.");
      const entries = result.entries.map((entry, index) => ({...entry, id: index + 1}));
      nextProductionId.current = entries.length;
      setProductionEntries(entries);
      setSavedSnapshot(JSON.stringify(entries));
      setSavedSimulation(result);
      setSaveMessage("");
      setSaveError("");
      setSaveNameOpen(false);
      setProductionPdfError("");
      setProductionError("");
      setManualTierSelection(null);
      setProductionMode(true);
      setSavedPickerOpen(false);
      setProductionOpen(true);
    } catch (error) {
      setSavedPickerError(error instanceof Error ? error.message : "Impossibile aprire la simulazione.");
    } finally {
      setSavedPickerBusy(false);
    }
  };

  const resetProductionSimulation = () => {
    if (!window.confirm("Azzerare la simulazione corrente? Le simulazioni salvate restano nell'archivio.")) return;
    setProductionEntries([]);
    setSavedSimulation(null);
    setSavedSnapshot("");
    setSaveMessage("");
    setSaveError("");
    setSaveNameOpen(false);
  };

  const exportProductionPdf = async () => {
    if (!productionEntries.length || productionPdfBusy) return;
    setProductionPdfBusy(true);
    setProductionPdfError("");
    try {
      const now = new Date();
      const filename = `Simulazione-produzione-${now.toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" }).replace(/\//g, "-")}.pdf`;
      await downloadProductionPdf(buildProductionPdf(productionEntries, productionTotals, now), filename);
    } catch (error) {
      console.error("Errore export simulazione produzione", error);
      setProductionPdfError("Impossibile esportare il PDF. Riprova.");
    } finally {
      setProductionPdfBusy(false);
    }
  };

  const addProductionEntry = () => {
    const count = Number(quantity);
    if (!customerType || !hasRealConsumption || !tierInfo.tier || !Number.isSafeInteger(count) || count < 1 || count > 10000 || result.gettone === null || result.premioRid === null || result.ricorrente === null) {
      setProductionError("Indica tipologia cliente, consumo annuo valido e quantità (1–10.000).");
      return;
    }
    const fixed = Boolean(bonusFissoLuceCard);
    const id = ++nextProductionId.current;
    setProductionEntries(current => [...current, {
      id,
      commodity, offer, customer: customerType, consumption: safeConsumption, quantity: count,
      fixedBonus: fixed, gettone: fixed ? Math.max(result.gettone!, bonusFissoLuceCard!.gettone) : result.gettone!,
      rid: fixed ? bonusFissoLuceCard!.premioRid : result.premioRid!,
      recurring: fixed ? bonusFissoLuceCard!.ricorrente : result.ricorrente!,
    }]);
    setProductionError("");
    setProductionOpen(true);
  };

  useEffect(() => {
    if (!productionOpen && !savedPickerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || saveBusy || savedPickerBusy) return;
      if (savedPickerOpen) setSavedPickerOpen(false);
      else if (saveNameOpen) setSaveNameOpen(false);
      else setProductionOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [productionOpen, savedPickerOpen, saveNameOpen, saveBusy, savedPickerBusy]);

  const tableRows = commodity === "Energia" ? ENERGY_TIERS : GAS_TIERS;
  const [selectedTableRow, setSelectedTableRow] = useState<{ table: string; row: string } | null>(null);

  useEffect(() => {
    if (!prefill) return;

    setCommodity(prefill.commodity);
    setAnnualConsumption(
      Number.isFinite(prefill.annualConsumption)
        ? prefill.annualConsumption
        : 0
    );
    setOffer(prefill.offer);
    setBonusFissoLuce(
      prefill.commodity === "Energia" &&
        prefill.bonusFissoLuce === true
    );
    setManualTierSelection(null);
    setSelectedTableRow(null);
    onPrefillConsumed?.();
  }, [prefill, onPrefillConsumed]);

  const toggleTableRow = (table: string, row: string) => {
    setSelectedTableRow((current) => current?.table === table && current.row === row ? null : { table, row });
  };

  const selectCommissionTier = (selectedCommodity: CommodityType, tier: CommissionTier, selectedOffer?: OfferType) => {
    setCommodity(selectedCommodity);
    setManualTierSelection(productionMode ? null : { commodity: selectedCommodity, tier });
    if (selectedOffer) setOffer(selectedOffer);
  };

  const longSimulation = useMemo(() => {
    const months = longMonths;
    const gettone = result.gettone ?? 0;
    const premioRid = result.premioRid ?? 0;
    const ricorrente = result.ricorrente ?? 0;
    const monthlyConsumption = safeConsumption / 12;
    const maintenanceRate = commodity === "Energia"
      ? monthlyEnergyMaintenance[monthlyConsumption <= 41000 ? 0 : 1].values[offer]
      : gasMaintenance[offer];
    const maintenance = commodity === "Energia"
      ? (monthlyConsumption / 1000) * maintenanceRate * months
      : monthlyConsumption * maintenanceRate * months;
    const portfolioThresholds = commodity === "Energia" ? energyPortfolioThresholds : gasPortfolioThresholds;
    const firstThreshold = portfolioThresholds[0].threshold;
    const portfolioTier = [...portfolioThresholds].reverse().find((item) => safeConsumption >= item.threshold);
    const portfolioPerSemester = portfolioTier
      ? portfolioTier.value
      : (safeConsumption / firstThreshold) * portfolioThresholds[0].value;
    const bonusGettone = bonusFissoLuceCard ? Math.max(0, 100 - gettone) : 0;
    const portfolioTotal = includePortfolioBonus ? portfolioPerSemester * Math.floor(months / 6) : 0;

    const initialGettone = gettone + bonusGettone;
    const thirteenthMonth = months >= 13 ? gettone * 0.25 : 0;
    const totalMatured =
      initialGettone +
      premioRid +
      ricorrente * months +
      maintenance +
      thirteenthMonth +
      portfolioTotal;
    const monthlyNetInitial =
      months > 1
        ? (
            totalMatured -
            gettone -
            bonusGettone -
            premioRid
          ) / months
        : 0;

    return {
      months,
      gettone,
      bonusGettone,
      initialGettone,
      premioRid,
      ricorrente,
      monthlyConsumption,
      maintenanceRate,
      maintenance,
      portfolioPerSemester,
      semesters: Math.floor(months / 6),
      thirteenthMonth,
      portfolioTotal,
      totalMatured,
      monthlyNetInitial,
    };
  }, [commodity, offer, result, safeConsumption, longMonths, bonusFissoLuceCard, includePortfolioBonus]);

  return (
    <>
      <style>{`
        .provv-shell {
          width: 100%;
          display: flex;
          flex-direction: column;
          gap: 18px;
          min-width: 0;
        }
        .provv-sim-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
        .provv-sim-button { border: 1px solid #cbd5e1; border-radius: 10px; background: white; color: #0f172a; font-size: 13px; font-weight: 850; padding: 11px 15px; cursor: pointer; min-height: 44px; }
        .provv-sim-button--active { background: #0f172a; color: white; border-color: #f97316; }
        .provv-sim-button--add { background: #ea580c; color: #fff; border-color: #ea580c; font-size: 16px; }
        .provv-sim-button:disabled { opacity: .5; cursor: not-allowed; }
        .provv-sim-inputs { display: flex; flex-wrap: wrap; gap: 14px; align-items: end; padding-top: 16px; border-top: 1px solid #e2e8f0; margin-top: 16px; }
        .provv-sim-choice { display: flex; gap: 8px; flex-wrap: wrap; }
        .provv-sim-choice label { display: flex; align-items: center; gap: 8px; cursor: pointer; padding: 10px 14px; min-height: 44px; border: 1px solid #cbd5e1; border-radius: 10px; font-weight: 800; font-size: 13px; }
        .provv-sim-choice label:has(input:checked) { background: #fff7ed; border-color: #f97316; color: #9a3412; }
        .provv-sim-save-form { margin-top: 16px; display: grid; gap: 10px; padding: 14px; border: 1px solid #cbd5e1; border-radius: 12px; background: #f8fafc; }
        .provv-sim-overlay { position: fixed; inset: 0; z-index: 9999; background: rgba(15,23,42,.58); display: flex; align-items: center; justify-content: center; padding: 12px; }
        .provv-sim-modal { box-sizing: border-box; background: #fff; border-radius: 18px; width: min(1050px, 100%); max-height: 90vh; max-height: 90dvh; overflow-y: auto; padding: 20px; box-shadow: 0 20px 70px #0f172a55; color: #0f172a; }
        .provv-sim-total-grid { display: grid; grid-template-columns: repeat(auto-fit,minmax(135px,1fr)); gap: 10px; margin: 14px 0; }
        .provv-sim-total-grid > div { background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding: 12px; display:flex; flex-direction:column; gap:5px; }
        .provv-sim-total-grid strong { font-size: 20px; }
        .provv-sim-entries { display: grid; gap: 8px; }
        .provv-sim-entry { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 12px; border: 1px solid #e2e8f0; border-radius: 10px; }
        .provv-sim-entry-info { flex: 1 1 210px; min-width: 0; }
        .provv-panel {
          width: 100%;
          background: #ffffff;
          border: 1px solid #e2e8f0;
          border-radius: 18px;
          padding: 20px;
          box-shadow: 0 4px 14px rgba(15, 23, 42, 0.04);
        }
        .provv-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 14px;
          align-items: end;
        }
        .provv-field {
          display: flex;
          flex-direction: column;
          gap: 8px;
          min-width: 0;
        }
        .provv-label {
          font-size: 13px;
          font-weight: 700;
          color: #334155;
          letter-spacing: 0.04em;
          text-transform: uppercase;
        }
        .provv-input,
        .provv-select {
          width: 100%;
          min-height: 42px;
          border: 1px solid #cbd5e1;
          border-radius: 10px;
          background: #fff;
          padding: 10px 12px;
          color: #0f172a;
          font-size: 15px;
          box-sizing: border-box;
        }
        .provv-checkbox {
          display: flex;
          align-items: center;
          gap: 10px;
          min-height: 42px;
          border: 1px solid #cbd5e1;
          border-radius: 10px;
          background: #f8fafc;
          padding: 10px 12px;
        }
        .provv-checkbox input {
          width: 18px;
          height: 18px;
        }
        .provv-commodity-switch {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
        }
        .provv-commodity-button {
          min-height: 48px;
          border: 2px solid transparent;
          border-radius: 10px;
          color: white;
          cursor: pointer;
          font-size: 14px;
          font-weight: 900;
          letter-spacing: 0.04em;
          opacity: 0.62;
          transition: opacity 0.2s ease, transform 0.2s ease, box-shadow 0.2s ease;
        }
        .provv-commodity-button:hover,
        .provv-commodity-button--active {
          opacity: 1;
          transform: translateY(-1px);
        }
        .provv-commodity-button--active {
          box-shadow: 0 0 0 3px rgba(15, 23, 42, 0.12);
        }
        .provv-commodity-button--energy {
          background: #f97316;
        }
        .provv-commodity-button--gas {
          background: #2563eb;
        }
        .provv-results {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 14px;
        }
        .provv-card {
          background: linear-gradient(180deg, #fff 0%, #f8fafc 100%);
          border: 1px solid #e2e8f0;
          border-radius: 14px;
          padding: 16px;
          min-height: 124px;
          display: flex;
          flex-direction: column;
          justify-content: center;
        }
        .provv-card--highlight {
          border-color: rgba(245, 158, 11, 0.35);
          box-shadow: inset 0 0 0 1px rgba(245, 158, 11, 0.18);
        }
        .provv-card--signature {
          background: linear-gradient(180deg, #fff7ed 0%, #ffedd5 100%);
          border: 2px solid #f97316;
          box-shadow: 0 5px 16px rgba(234, 88, 12, 0.14);
        }
        .provv-card--signature-gas {
          background: linear-gradient(180deg, #eff6ff 0%, #dbeafe 100%);
          border-color: #2563eb;
          box-shadow: 0 5px 16px rgba(37, 99, 235, 0.14);
        }
        .provv-card__label {
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: #64748b;
          margin-bottom: 8px;
        }
        .provv-card__value {
          font-size: clamp(1.45rem, 2vw, 2.1rem);
          font-weight: 800;
          color: #0f172a;
        }
        .provv-bonus-values {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 12px;
          margin-top: 12px;
        }
        .provv-bonus-value {
          padding: 12px;
          border-radius: 10px;
          background: rgba(245, 158, 11, 0.1);
        }
        .provv-bonus-value strong {
          display: block;
          margin-top: 4px;
          font-size: clamp(1.3rem, 2vw, 2rem);
          color: #0f172a;
        }
        .provv-long-toggle {
          width: 100%;
          border: 0;
          border-radius: 14px;
          padding: 18px 20px;
          background: ${commodity === "Energia" ? "#fff7ed" : "#eff6ff"};
          color: ${commodity === "Energia" ? "#9a3412" : "#1d4ed8"};
          font-size: 1.05rem;
          font-weight: 900;
          letter-spacing: 0.04em;
          text-align: left;
          cursor: pointer;
        }
        .provv-semester-toggle {
          border: 1px solid #cbd5e1;
          border-radius: 10px;
          padding: 10px 12px;
          background: #f8fafc;
          color: #334155;
          font-size: 12px;
          font-weight: 800;
          text-align: left;
          cursor: pointer;
        }
        .provv-semester-toggle--active {
          border-color: #2563eb;
          background: #dbeafe;
          color: #1d4ed8;
        }
        .provv-long-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
          margin-top: 16px;
        }
        .provv-long-item {
          padding: 14px;
          border: 1px solid #e2e8f0;
          border-radius: 12px;
          background: #f8fafc;
        }
        .provv-long-item__label {
          color: #475569;
          font-size: 12px;
          font-weight: 800;
          text-transform: uppercase;
        }
        .provv-long-item__value {
          margin-top: 5px;
          color: #0f172a;
          font-size: 1.2rem;
          font-weight: 900;
        }
        .provv-long-item__detail {
          margin-top: 5px;
          color: #64748b;
          font-size: 12px;
          line-height: 1.45;
        }
        .provv-long-total {
          margin-top: 16px;
          padding: 20px;
          border-radius: 14px;
          background: ${commodity === "Energia" ? "#f97316" : "#2563eb"};
          color: white;
        }
        .provv-long-total__row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 24px;
        }
        .provv-long-total__main {
          min-width: 0;
        }
        .provv-long-total strong {
          display: block;
          margin-top: 5px;
          font-size: clamp(1.8rem, 4vw, 3rem);
        }
        .provv-long-total__monthly {
          flex: 0 0 auto;
          min-width: 240px;
          padding-left: 24px;
          border-left: 1px solid rgba(255,255,255,0.38);
          text-align: right;
        }
        .provv-long-total__monthly-value {
          margin-top: 5px;
          font-size: clamp(1.55rem, 3vw, 2.35rem);
          font-weight: 900;
          white-space: nowrap;
        }
        .provv-long-total__monthly-detail {
          margin-top: 5px;
          max-width: 360px;
          color: rgba(255,255,255,0.86);
          font-size: 11px;
          line-height: 1.4;
        }
        .provv-col-standard {
          background: #ffedd5 !important;
        }
        .provv-col-unica {
          background: #fef9c3 !important;
        }
        .provv-col-special {
          background: #fee2e2 !important;
        }
        .provv-col-standard--gas {
          background: #dbeafe !important;
        }
        .provv-col-unica--gas {
          background: #bfdbfe !important;
        }
        .provv-col-special--gas {
          background: #93c5fd !important;
        }
        .provv-section {
          background: #fff;
          border: 1px solid #e2e8f0;
          border-radius: 18px;
          padding: 18px;
        }
        .provv-section h3 {
          margin: 0 0 14px 0;
          font-size: 1.15rem;
          color: #0f172a;
        }
        .provv-table-wrap {
          width: 100%;
          overflow-x: auto;
          border-radius: 12px;
          border: 1px solid #e2e8f0;
        }
        .provv-table {
          width: 100%;
          min-width: 760px;
          border-collapse: collapse;
          background: #fff;
        }
        .provv-table th,
        .provv-table td {
          border-bottom: 1px solid #e2e8f0;
          padding: 10px 12px;
          text-align: left;
          vertical-align: middle;
          font-size: 14px;
        }
        .provv-table th {
          background: #f8fafc;
          color: #0f172a;
          font-weight: 800;
          font-size: 14px;
          text-transform: uppercase;
          letter-spacing: 0.03em;
        }
        .provv-table tbody tr:nth-child(even) {
          background: rgba(248, 250, 252, 0.6);
        }
        .provv-table tbody tr.provv-row-selected--energia {
          background: #fff7ed;
          box-shadow: inset 4px 0 0 #f97316;
        }
        .provv-table tbody tr.provv-row-selected--gas {
          background: #eff6ff;
          box-shadow: inset 4px 0 0 #2563eb;
        }
        .provv-table tbody tr.provv-row-selected--energia > td,
        .provv-table tbody tr.provv-row-selected--gas > td {
          border-top: 1px solid #f97316;
          border-bottom: 1px solid #f97316;
        }
        .provv-table tbody tr.provv-row-selected--gas > td {
          border-top-color: #2563eb;
          border-bottom-color: #2563eb;
        }
        .provv-table tbody tr.provv-row-selected--energia > td:first-child,
        .provv-table tbody tr.provv-row-selected--gas > td:first-child {
          border-left: 1px solid #f97316;
        }
        .provv-table tbody tr.provv-row-selected--energia > td:last-child,
        .provv-table tbody tr.provv-row-selected--gas > td:last-child {
          border-right: 1px solid #f97316;
        }
        .provv-table tbody tr.provv-row-selected--gas > td:first-child {
          border-left-color: #2563eb;
        }
        .provv-table tbody tr.provv-row-selected--gas > td:last-child {
          border-right-color: #2563eb;
        }
        .provv-table tbody tr.provv-manual-row-selected > td {
          border-top: 1px solid #64748b;
          border-bottom: 1px solid #64748b;
        }
        .provv-table tbody tr.provv-manual-row-selected > td:first-child {
          border-left: 1px solid #64748b;
        }
        .provv-table tbody tr.provv-manual-row-selected > td:last-child {
          border-right: 1px solid #64748b;
        }
        .provv-table tbody tr.provv-row-selected--energia,
        .provv-table tbody tr.provv-row-selected--gas,
        .provv-table tbody tr.provv-manual-row-selected {
          cursor: pointer;
        }
        .provv-badge {
          display: inline-block;
          padding: 6px 10px;
          border-radius: 999px;
          background: rgba(14, 165, 233, 0.12);
          color: #0f172a;
          font-weight: 700;
          font-size: 12px;
        }
        .provv-note {
          padding: 10px 12px;
          border-radius: 10px;
          background: #fef3c7;
          border: 1px solid #facc15;
          color: #78350f;
          font-size: 13px;
          line-height: 1.5;
        }
        .provv-production-grid {
          display: grid;
          grid-template-columns: repeat(5, minmax(0, 1fr));
          gap: 12px;
        }
        .provv-production-card {
          background: linear-gradient(180deg, #fff 0%, #f8fafc 100%);
          border: 1px solid #e2e8f0;
          border-radius: 12px;
          padding: 14px;
          display: flex;
          flex-direction: column;
          justify-content: center;
          min-height: 170px;
        }
        .provv-production-card__amount {
          font-size: clamp(1.1rem, 2vw, 1.8rem);
          font-weight: 900;
          color: #0f172a;
          margin-bottom: 10px;
        }
        .provv-production-card__text {
          color: #334155;
          font-size: 14px;
          line-height: 1.55;
          white-space: pre-line;
        }
        @media (max-width: 900px) {
          .provv-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .provv-results {
            grid-template-columns: 1fr;
          }
          .provv-production-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }
        @media (max-width: 640px) {
          .provv-long-total__row {
            align-items: stretch;
            flex-direction: column;
            gap: 14px;
          }
          .provv-long-total__monthly {
            min-width: 0;
            padding-top: 14px;
            padding-left: 0;
            border-top: 1px solid rgba(255,255,255,0.38);
            border-left: 0;
            text-align: left;
          }
          .provv-long-total__monthly-detail {
            max-width: none;
          }
          .provv-panel,
          .provv-section {
            padding: 14px;
          }
          .provv-grid,
          .provv-production-grid,
          .provv-long-grid,
          .provv-bonus-values {
            grid-template-columns: 1fr;
          }
        }
      `}</style>

      <div className="provv-shell">
        <div className="provv-sim-toolbar">
          <button type="button" className={`provv-sim-button${productionMode ? " provv-sim-button--active" : ""}`} aria-pressed={productionMode} onClick={() => {
            setProductionMode(current => !current);
            setManualTierSelection(null);
            setProductionError("");
          }}>{productionMode ? "✓ SIMULA PRODUZIONE" : "SIMULA PRODUZIONE"}</button>
          <button type="button" className="provv-sim-button" disabled={savedPickerBusy || saveBusy} onClick={() => void loadSavedList()}>APRI SIMULAZIONE PROVVIGIONE</button>
          {productionMode && <button type="button" className="provv-sim-button" onClick={() => setProductionOpen(true)}>RIEPILOGO ({productionTotals.count}) · {formatMoney(productionTotals.total)}</button>}
          {productionMode && <span style={{color:"#475569",fontSize:13}}>Aggiungi i contratti di un mese, anche di offerte diverse.</span>}
        </div>
        <div className="provv-panel">
          <div className="provv-grid">
            <div className="provv-field">
              <label className="provv-label">Energia / Gas</label>
              <div className="provv-commodity-switch">
                <button
                  type="button"
                  className={`provv-commodity-button provv-commodity-button--energy${commodity === "Energia" ? " provv-commodity-button--active" : ""}`}
                  onClick={() => { setCommodity("Energia"); setManualTierSelection(null); setSelectedTableRow(null); }}
                >
                  ⚡ ENERGIA
                </button>
                <button
                  type="button"
                  className={`provv-commodity-button provv-commodity-button--gas${commodity === "Gas" ? " provv-commodity-button--active" : ""}`}
                  onClick={() => { setCommodity("Gas"); setManualTierSelection(null); setSelectedTableRow(null); }}
                >
                  🔥 GAS
                </button>
              </div>
            </div>

            <div className="provv-field">
              <label className="provv-label">Consumo annuo</label>
              <input
                className="provv-input"
                type="number"
                min={0}
                step={1}
                value={annualConsumption}
                onChange={(event) => { setAnnualConsumption(event.target.value); setManualTierSelection(null); }}
              />
            </div>

            <div className="provv-field">
              <label className="provv-label">Offerta</label>
              <select
                className="provv-select"
                value={offer}
                onChange={(event) => setOffer(event.target.value as OfferType)}
              >
                <option value="STANDARD">STANDARD</option>
                <option value="UNICA">UNICA</option>
                <option value="SPECIAL">SPECIAL</option>
              </select>
            </div>

            {commodity === "Energia" && (
              <div className="provv-field">
                <label className="provv-label" style={{ opacity: 0 }}>Bonus</label>
                <label className="provv-checkbox" htmlFor="bonus-fisso-luce">
                  <input
                    id="bonus-fisso-luce"
                    type="checkbox"
                    checked={bonusFissoLuce && (!productionMode || customerType === "DOMESTICO")}
                    disabled={productionMode && customerType !== "DOMESTICO"}
                    onChange={(event) => setBonusFissoLuce(event.target.checked)}
                  />
                  <span>Bonus prezzo fisso luce DOMESTICO</span>
                </label>
              </div>
            )}
          </div>
          {productionMode && <div className="provv-sim-inputs">
            <div className="provv-field">
              <label className="provv-label">Tipologia cliente</label>
              <div className="provv-sim-choice" role="group" aria-label="Tipologia cliente">
                {(["DOMESTICO", "BUSINESS"] as const).map(type => <label key={type}>
                  <input type="radio" name="provv-production-customer" checked={customerType === type} onChange={() => {setCustomerType(type); if (type === "BUSINESS") setBonusFissoLuce(false); setProductionError("");}} />
                  {type}
                </label>)}
              </div>
            </div>
            <div className="provv-field" style={{width:130}}>
              <label className="provv-label" htmlFor="provv-production-quantity">Quantità</label>
              <input id="provv-production-quantity" type="number" className="provv-input" min={1} max={10000} step={1} value={quantity} onChange={event => setQuantity(event.target.value)} />
            </div>
            <span style={{color:"#475569",fontSize:13}}>Il consumo è annuo per singolo contratto.</span>
          </div>}
        </div>

        <div className="provv-panel">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
            <div className="provv-badge">{commodity} · {offer}</div>
            <div style={{ fontWeight: 700, color: "#334155" }}>Fascia: {result.fascia}</div>
          </div>

          <div className="provv-results">
            <div className="provv-card provv-card--highlight">
              <div className="provv-card__label">{result.gettoneLabel}</div>
              <div className="provv-card__value">{result.gettone !== null ? formatMoney(result.gettone) : "-"}</div>
            </div>
            <div className="provv-card">
              <div className="provv-card__label">Premio RID</div>
              <div className="provv-card__value">{result.premioRid !== null ? formatMoney(result.premioRid) : "-"}</div>
            </div>
            <div className={`provv-card provv-card--signature${commodity === "Gas" ? " provv-card--signature-gas" : ""}`}>
              <div className="provv-card__label">Gettone alla firma</div>
              <div className="provv-card__value">
                {result.gettone !== null && result.premioRid !== null ? formatMoney(result.gettone + result.premioRid) : "-"}
              </div>
              <div style={{ marginTop: 6, color: commodity === "Gas" ? "#1d4ed8" : "#9a3412", fontSize: 12, fontWeight: 700 }}>Gettone + Premio RID</div>
              {productionMode && <button type="button" className="provv-sim-button provv-sim-button--add" style={{marginTop:10,alignSelf:"flex-start"}} onClick={addProductionEntry} aria-label="Aggiungi configurazione alla simulazione">＋ AGGIUNGI</button>}
            </div>
            <div className="provv-card">
              <div className="provv-card__label">{result.recurringLabel}</div>
              <div className="provv-card__value">{result.ricorrente !== null ? formatMoney(result.ricorrente) : "-"}</div>
            </div>
          </div>

          {productionMode && productionError && <p role="alert" style={{color:"#b91c1c",fontWeight:700}}>{productionError}</p>}
          {bonusFissoLuceCard && (
            <div style={{ marginTop: 14 }} className="provv-card provv-card--highlight">
              <div className="provv-card__label">{bonusFissoLuceCard.title}</div>
              <div className="provv-bonus-values">
                <div className="provv-bonus-value"><div className="provv-card__label">GETTONE</div><strong>{formatMoney(bonusFissoLuceCard.gettone)}</strong></div>
                <div className="provv-bonus-value"><div className="provv-card__label">PREMIO RID</div><strong>{formatMoney(bonusFissoLuceCard.premioRid)}</strong></div>
                <div className="provv-bonus-value"><div className="provv-card__label">RICORRENTE</div><strong>{formatMoney(bonusFissoLuceCard.ricorrente)}</strong></div>
              </div>
            </div>
          )}
        </div>

        <div className="provv-section">
          <button className="provv-long-toggle" type="button" onClick={() => setLongSimulationOpen((isOpen) => !isOpen)}>
            SIMULAZIONE LUNGO PERIODO {longSimulationOpen ? "−" : "+"}
          </button>

          {longSimulationOpen && (
            !hasRealConsumption ? (
              <div className="provv-note" style={{ marginTop: 16 }}>
                Inserisci il consumo annuo per calcolare mantenimento e simulazione lungo periodo.
              </div>
            ) : (
            <div>
              <div className="provv-field" style={{ maxWidth: 320, marginTop: 16 }}>
                <label className="provv-label" htmlFor="long-period">Periodo di permanenza</label>
                <select
                  id="long-period"
                  className="provv-select"
                  value={longMonths}
                  onChange={(event) => setLongMonths(Number(event.target.value))}
                >
                  {Array.from({ length: 24 }, (_, index) => index + 1).map((months) => (
                    <option key={months} value={months}>{months} {months === 1 ? "mese" : "mesi"}</option>
                  ))}
                  {[36, 48, 60, 72, 84, 96, 108, 120].map((months) => (
                    <option key={months} value={months}>{months / 12} anni ({months} mesi)</option>
                  ))}
                </select>
              </div>
              <button
                className={`provv-semester-toggle${includePortfolioBonus ? " provv-semester-toggle--active" : ""}`}
                type="button"
                style={{ marginTop: 12 }}
                onClick={() => setIncludePortfolioBonus((isIncluded) => !isIncluded)}
              >
                PREMIO SEMESTRALE · {includePortfolioBonus ? "INCLUSO NEL CALCOLO" : "NON INCLUSO"}
              </button>

              <div className="provv-long-grid">
                <div className="provv-long-item">
                  <div className="provv-long-item__label">Gettone originario</div>
                  <div className="provv-long-item__value">{formatMoney(longSimulation.gettone)}</div>
                  <div className="provv-long-item__detail">{result.gettoneLabel}</div>
                </div>
                {bonusFissoLuceCard && (
                  <div className="provv-long-item">
                    <div className="provv-long-item__label">Bonus prezzo fisso</div>
                    <div className="provv-long-item__value">{formatMoney(longSimulation.bonusGettone)}</div>
                    <div className="provv-long-item__detail">Differenza necessaria per arrivare a {formatMoney(100)}</div>
                  </div>
                )}
                {bonusFissoLuceCard && (
                  <div className="provv-long-item">
                    <div className="provv-long-item__label">Gettone complessivo iniziale</div>
                    <div className="provv-long-item__value">{formatMoney(longSimulation.initialGettone)}</div>
                    <div className="provv-long-item__detail">Gettone originario + bonus prezzo fisso</div>
                  </div>
                )}
                <div className="provv-long-item">
                  <div className="provv-long-item__label">Premio RID iniziale</div>
                  <div className="provv-long-item__value">{formatMoney(longSimulation.premioRid)}</div>
                  <div className="provv-long-item__detail">Gettone + Premio RID: {formatMoney(longSimulation.gettone + longSimulation.premioRid)}</div>
                </div>
                <div className="provv-long-item">
                  <div className="provv-long-item__label">Ricorrente mensile maturato</div>
                  <div className="provv-long-item__value">{formatMoney(longSimulation.ricorrente * longSimulation.months)}</div>
                  <div className="provv-long-item__detail">{formatMoney(longSimulation.ricorrente)} x {longSimulation.months} mesi</div>
                </div>
                <div className="provv-long-item">
                  <div className="provv-long-item__label">Mantenimento sul consumo</div>
                  <div className="provv-long-item__value">{formatMoney(longSimulation.maintenance)}</div>
                  <div className="provv-long-item__detail">
                    Consumo mensile: {longSimulation.monthlyConsumption.toLocaleString("it-IT", { maximumFractionDigits: 2 })} {commodity === "Energia" ? "kWh" : "Smc"} · Tariffa: {formatMoney(longSimulation.maintenanceRate)} /{commodity === "Energia" ? "MWh" : "Smc"} · {longSimulation.months} mesi
                  </div>
                </div>
                {longSimulation.thirteenthMonth > 0.1 && (
                  <div className="provv-long-item">
                    <div className="provv-long-item__label">Bonus 13° mese</div>
                    <div className="provv-long-item__value">{formatMoney(longSimulation.thirteenthMonth)}</div>
                    <div className="provv-long-item__detail">25% del gettone iniziale, una sola volta</div>
                  </div>
                )}
                {includePortfolioBonus && (
                  <div className="provv-long-item">
                    <div className="provv-long-item__label">Contributo premio semestrale</div>
                    <div className="provv-long-item__value">{formatMoney(longSimulation.portfolioTotal)}</div>
                    <div className="provv-long-item__detail">{formatMoney(longSimulation.portfolioPerSemester)} per semestre x {longSimulation.semesters} semestri maturati</div>
                  </div>
                )}
              </div>

              <div className="provv-long-total">
                <div className="provv-long-total__row">
                  <div className="provv-long-total__main">
                    <div className="provv-card__label" style={{ color: "rgba(255,255,255,0.82)" }}>TOTALE MATURATO NEL PERIODO</div>
                    <strong>{formatMoney(longSimulation.totalMatured)}</strong>
                    <div style={{ marginTop: 8, fontSize: 12, lineHeight: 1.5 }}>
                      Gettone originario{bonusFissoLuceCard ? " + differenza bonus prezzo fisso" : ""} + Premio RID + ricorrente + mantenimento + bonus 13° mese sul gettone originario{includePortfolioBonus ? " + premio semestrale" : ""}
                    </div>
                  </div>

                  {longSimulation.months > 1 && (
                    <div className="provv-long-total__monthly">
                      <div className="provv-card__label" style={{ color: "rgba(255,255,255,0.82)" }}>
                        MEDIA MENSILE AL NETTO DELL'INIZIALE
                      </div>
                      <div className="provv-long-total__monthly-value">
                        {formatMoney(longSimulation.monthlyNetInitial)} / mese
                      </div>
                      <div className="provv-long-total__monthly-detail">
                        (Totale − gettone iniziale{bonusFissoLuceCard ? " − bonus prezzo fisso" : ""} − Premio RID) / {longSimulation.months} mesi
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
            )
          )}
        </div>

        <div className="provv-section">
          <h3>{commodity === "Energia" ? "Tabella Energia" : "Tabella Gas"}</h3>
          <div className="provv-table-wrap">
            <table className="provv-table">
              <thead>
                <tr>
                  <th>Consumo annuale</th>
                  <th className={`provv-col-standard${commodity === "Gas" ? " provv-col-standard--gas" : ""}`}>Gettone Standard</th>
                  <th>Premio RID</th>
                  <th>Ricorrente mensile</th>
                  <th className={`provv-col-unica${commodity === "Gas" ? " provv-col-unica--gas" : ""}`}>Gettone Unica</th>
                  <th className={`provv-col-special${commodity === "Gas" ? " provv-col-special--gas" : ""}`}>Gettone Special</th>
                  <th>Ricorrente Unica/Special</th>
                </tr>
              </thead>
              <tbody>
                {tableRows.map((tier) => {
                  const isSelected = Boolean(activeTierInfo.tier && tier.label === activeTierInfo.tier.label);
                  const selectedClass = isSelected
                    ? commodity === "Energia" ? "provv-row-selected--energia" : "provv-row-selected--gas"
                    : "";

                  return (
                    <tr
                      key={tier.label}
                      className={selectedClass}
                      onClick={() => selectCommissionTier(commodity, tier)}
                    >
                      <td>{tier.label}</td>
                      <td
                        className={`provv-col-standard${commodity === "Gas" ? " provv-col-standard--gas" : ""}`}
                        onClick={() => selectCommissionTier(commodity, tier, "STANDARD")}
                      >{formatMoney(tier.gettone)}</td>
                      <td>{formatMoney(tier.premioRid)}</td>
                      <td>{formatMoney(tier.ricorrente)}</td>
                      <td
                        className={`provv-col-unica${commodity === "Gas" ? " provv-col-unica--gas" : ""}`}
                        onClick={() => selectCommissionTier(commodity, tier, "UNICA")}
                      >{formatMoney(tier.gettoneUnica)}</td>
                      <td
                        className={`provv-col-special${commodity === "Gas" ? " provv-col-special--gas" : ""}`}
                        onClick={() => selectCommissionTier(commodity, tier, "SPECIAL")}
                      >{formatMoney(tier.gettoneSpecial)}</td>
                      <td>{formatMoney(tier.ricorrenteUnicaSpecial)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="provv-section">
          <h3>MANTENIMENTO SUL CONSUMO MENSILE {commodity === "Energia" ? "ENERGIA" : "GAS"}</h3>
          {commodity === "Energia" ? (
            <div className="provv-table-wrap">
              <table className="provv-table">
                <thead>
                  <tr>
                    <th>Categoria</th>
                    <th>STANDARD</th>
                    <th>UNICA</th>
                    <th>SPECIAL</th>
                  </tr>
                </thead>
                <tbody>
                  {monthlyEnergyMaintenance.map((row) => (
                    <tr
                      key={row.title}
                      className={selectedTableRow?.table === "maintenance-energia" && selectedTableRow.row === row.title ? "provv-manual-row-selected" : ""}
                      onClick={() => toggleTableRow("maintenance-energia", row.title)}
                    >
                      <td>{row.title}</td>
                      <td>{formatMoney(row.values.STANDARD)} /MWh</td>
                      <td>{formatMoney(row.values.UNICA)} /MWh</td>
                      <td>{formatMoney(row.values.SPECIAL)} /MWh</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="provv-table-wrap">
              <table className="provv-table">
                <thead>
                  <tr>
                    <th>Offerta</th>
                    <th>Valore</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(gasMaintenance).map(([key, value]) => (
                    <tr
                      key={key}
                      className={selectedTableRow?.table === "maintenance-gas" && selectedTableRow.row === key ? "provv-manual-row-selected" : ""}
                      onClick={() => toggleTableRow("maintenance-gas", key)}
                    >
                      <td>{key}</td>
                      <td>{formatMoney(value)} /Smc</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="provv-section">
          <h3>PREMIO SEMESTRALE PORTAFOGLIO {commodity === "Energia" ? "ENERGIA" : "GAS"}</h3>
          <div className="provv-table-wrap">
            <table className="provv-table">
              <thead>
                <tr>
                  <th>Fascia</th>
                  <th>Premio</th>
                </tr>
              </thead>
              <tbody>
                {(commodity === "Energia" ? energyPortfolioBonus : gasPortfolioBonus).map((item) => (
                  <tr
                    key={item.range}
                    className={selectedTableRow?.table === `portfolio-${commodity}` && selectedTableRow.row === item.range ? "provv-manual-row-selected" : ""}
                    onClick={() => toggleTableRow(`portfolio-${commodity}`, item.range)}
                  >
                    <td>{item.range}</td>
                    <td>{formatMoney(item.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 12 }} className="provv-note"><strong>AL 13° MESE:</strong> ulteriore 25% del gettone iniziale</div>
        </div>

        <div className="provv-section">
          <h3>PREMIO PRODUZIONE MENSILE LUCE</h3>
          <div style={{ marginBottom: 12, color: "#475569", fontWeight: 600 }}>Validità produzioni 11/08/2026 – 10/01/2027</div>
          <div className="provv-production-grid">
            {productionLights.map((item) => (
              <div key={item.amount} className="provv-production-card">
                <div className="provv-production-card__amount">{formatMoney(item.amount)}</div>
                <div className="provv-production-card__text">{item.alternatives.map(alt => `${alt.count} BUS con almeno ${alt.consumption.toLocaleString("it-IT")} kWh/anno`).join("\noppure\n")}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="provv-note" style={{ marginTop: 8 }}>
          Da verificare sulla tabella originale: tra 900.001 e 990.000 kWh non è indicata alcuna fascia.
        </div>
      </div>
      {productionMode && productionOpen && <div className="provv-sim-overlay" onClick={() => { if (!saveBusy && !saveNameOpen) setProductionOpen(false); }}>
        <section className="provv-sim-modal" role="dialog" aria-modal="true" aria-labelledby="provv-sim-title" onClick={event => event.stopPropagation()}>
          <div className="provv-sim-toolbar" style={{justifyContent:"space-between"}}>
            <h2 id="provv-sim-title" style={{margin:0,fontSize:21}}>RIEPILOGO SIMULAZIONE PRODUZIONE</h2>
            <button type="button" className="provv-sim-button" autoFocus disabled={saveBusy} onClick={() => {setSaveNameOpen(false); setProductionOpen(false);}}>CHIUDI ✕</button>
          </div>
          {savedSimulation && <p style={{margin:"8px 0",fontSize:13,color:"#475569"}}><strong>{savedSimulation.name}</strong>{isProductionDirty ? " · Modifiche non salvate" : " · Salvata su Supabase"}</p>}
          <div className="provv-sim-total-grid">
            <div><small>CONTRATTI TOTALI</small><strong>{productionTotals.count}</strong></div>
            <div><small>GETTONI</small><strong>{formatMoney(productionTotals.gettone)}</strong></div>
            <div><small>PREMIO RID</small><strong>{formatMoney(productionTotals.rid)}</strong></div>
            <div><small>PREMIO PRODUZIONE</small><strong style={{color:productionTotals.bonus ? "#15803d" : "#475569"}}>{formatMoney(productionTotals.bonus)}</strong></div>
            <div style={{background:"#fff7ed",borderColor:"#f97316"}}><small>TOTALE ALLA FIRMA + PREMIO</small><strong>{formatMoney(productionTotals.total)}</strong></div>
            <div><small>RICORRENTE MENSILE</small><strong>{formatMoney(productionTotals.recurring)}</strong></div>
            <div><small>MANTENIMENTO MENSILE STIMATO</small><strong>{formatMoney(productionTotals.maintenance)}</strong></div>
            <div style={{background:"#eff6ff",borderColor:"#93c5fd"}}><small>TOTALE MENSILE STIMATO</small><strong>{formatMoney(productionTotals.recurring + productionTotals.maintenance)}</strong></div>
          </div>
          <div className="provv-note" style={{marginBottom:14}}>
            <strong>BUSINESS LUCE: {productionTotals.businessCount} contratti · {productionTotals.businessConsumption.toLocaleString("it-IT")} kWh/anno</strong>
            <div>Totale luce: {productionTotals.energy.toLocaleString("it-IT")} kWh/anno · Totale gas: {productionTotals.gas.toLocaleString("it-IT")} Smc/anno</div>
          </div>
          <div className="provv-sim-entries">
            {productionEntries.length === 0 && <p style={{color:"#64748b"}}>Nessuna configurazione aggiunta.</p>}
            {productionGroups(productionEntries).map(group => <section key={group.label} style={{border:`1px solid ${group.border}`,borderRadius:12,overflow:"hidden",background:group.fill}}>
              <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,flexWrap:"wrap",padding:"12px 14px",borderBottom:`1px solid ${group.border}`,color:group.color,fontWeight:850}}>
                <strong style={{fontSize:15}}>{group.label}</strong>
                <span style={{fontSize:13}}>{group.count.toLocaleString("it-IT")} {group.count === 1 ? "contratto" : "contratti"}</span>
              </div>
              <div className="provv-sim-entries" style={{padding:8}}>
                {group.entries.map(entry => <div className="provv-sim-entry" style={{background:"#ffffff"}} key={entry.id}>
              <div className="provv-sim-entry-info"><strong>{entry.quantity} × {entry.offer}</strong>
                <div style={{fontSize:13,color:"#475569",marginTop:4}}>{entry.consumption.toLocaleString("it-IT")} {entry.commodity === "Energia" ? "kWh" : "Smc"}/anno per contratto{entry.fixedBonus ? " · Bonus prezzo fisso" : ""}</div>
              </div>
              <div><small>Alla firma</small><div><strong>{formatMoney((entry.gettone + entry.rid) * entry.quantity)}</strong></div></div>
              <div><small>Ricorrente/mese</small><div><strong>{formatMoney(entry.recurring * entry.quantity)}</strong></div></div>
              <button type="button" className="provv-sim-button" aria-label={`Elimina configurazione ${entry.id}`} disabled={saveBusy} onClick={() => {setSaveMessage(""); setProductionEntries(current => current.filter(item => item.id !== entry.id));}}>ELIMINA</button>
            </div>)}

              </div>
            </section>)}
          </div>
          {saveMessage && !isProductionDirty && <p role="status" style={{color:"#15803d",fontWeight:750}}>{saveMessage}</p>}
          {saveNameOpen && <form className="provv-sim-save-form" onSubmit={event => {event.preventDefault(); void saveProductionSimulation();}}>
            <label className="provv-label" htmlFor="production-save-name">NOME DELLA SIMULAZIONE</label>
            <input id="production-save-name" className="provv-input" value={saveName} maxLength={120} required autoFocus disabled={saveBusy} onChange={event => setSaveName(event.target.value)} />
            {saveError && <span role="alert" style={{color:"#b91c1c",fontWeight:700}}>{saveError}</span>}
            <div className="provv-sim-toolbar">
              <button type="submit" className="provv-sim-button provv-sim-button--active" disabled={saveBusy || !saveName.trim()}>{saveBusy ? "SALVATAGGIO…" : "CONFERMA SALVATAGGIO"}</button>
              <button type="button" className="provv-sim-button" disabled={saveBusy} onClick={() => setSaveNameOpen(false)}>ANNULLA</button>
            </div>
          </form>}
          {productionPdfError && <p role="alert" style={{color:"#b91c1c",fontWeight:700}}>{productionPdfError}</p>}
          <div className="provv-sim-toolbar" style={{marginTop:16,justifyContent:"space-between"}}>
            <div className="provv-sim-toolbar">
              <button type="button" className="provv-sim-button" style={{background:"#fff7ed",color:"#9a3412",borderColor:"#f97316"}} disabled={!productionEntries.length || productionPdfBusy} onClick={() => void exportProductionPdf()}>{productionPdfBusy ? "ESPORTAZIONE…" : "↓ ESPORTA PDF"}</button>
              <button type="button" className="provv-sim-button" style={{background:"#ecfdf5",color:"#166534",borderColor:"#86efac"}} disabled={!productionEntries.length || saveBusy} onClick={startSaveSimulation}>SALVA</button>
              <button type="button" className="provv-sim-button" disabled={!productionEntries.length || saveBusy} onClick={resetProductionSimulation}>AZZERA SIMULAZIONE</button>
            </div>
            <button type="button" className="provv-sim-button provv-sim-button--active" disabled={saveBusy} onClick={() => {setSaveNameOpen(false);setProductionOpen(false);}}>AGGIUNGI ALTRO</button>
          </div>
        </section>
      </div>}
      {savedPickerOpen && <div className="provv-sim-overlay" onClick={() => {if (!savedPickerBusy) setSavedPickerOpen(false);}}>
        <section className="provv-sim-modal" style={{maxWidth:720}} role="dialog" aria-modal="true" aria-labelledby="provv-saved-title" onClick={event => event.stopPropagation()}>
          <div className="provv-sim-toolbar" style={{justifyContent:"space-between",marginBottom:16}}>
            <h2 id="provv-saved-title" style={{margin:0,fontSize:21}}>APRI SIMULAZIONE PROVVIGIONE</h2>
            <button type="button" className="provv-sim-button" autoFocus disabled={savedPickerBusy} onClick={() => setSavedPickerOpen(false)}>CHIUDI ✕</button>
          </div>
          {savedPickerBusy && <p role="status" style={{color:"#475569"}}>Caricamento…</p>}
          {savedPickerError && <div role="alert" style={{color:"#b91c1c",marginBottom:12}}>{savedPickerError} <button type="button" className="provv-sim-button" disabled={savedPickerBusy} onClick={() => void loadSavedList()}>RIPROVA</button></div>}
          {!savedPickerBusy && !savedPickerError && !savedList.length && <p style={{color:"#64748b"}}>Non hai ancora salvato simulazioni.</p>}
          <div className="provv-sim-entries">
            {savedList.map(item => <div className="provv-sim-entry" key={item.id}>
              <div className="provv-sim-entry-info" style={{overflowWrap:"anywhere"}}>
                <strong>{item.name}</strong>
                <div style={{fontSize:13,color:"#475569",marginTop:4}}>{item.contract_count.toLocaleString("it-IT")} contratti · {new Date(item.updated_at).toLocaleString("it-IT", {dateStyle:"short",timeStyle:"short"})}</div>
              </div>
              <button type="button" className="provv-sim-button provv-sim-button--active" disabled={savedPickerBusy} onClick={() => void openSavedSimulation(item)}>APRI</button>
            </div>)}
          </div>
        </section>
      </div>}
    </>
  );
}
