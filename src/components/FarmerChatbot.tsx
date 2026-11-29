import { useEffect, useRef, useState } from "react";
import { MessageCircleQuestion, Send, X, Bot } from "lucide-react";
import { useLocation } from "react-router-dom";
import { useRole } from "../lib/role";
import { useLang, type Lang } from "../lib/i18n";
import {
  advisoriesForFarmer, benefitsByFarmer, communityPosts, farmerById, fieldReadingsByFarmer, lotsByFarmer, marketSignalsForCrops, pgById,
  plansByFarmer, SHEP_PLANS, transactions,
} from "../data/seed";
import { HARYANA_MANDIS } from "../data/haryanaMaster";
import { haversineMeters, seededFarmerHome } from "../lib/geo";
import type { FarmerMember } from "../data/types";

// Rule-based farmer assistant. It answers from the farmer's own platform data (prices, mandis,
// benefits, field readings, advisories, sales, PG, crop plans) in Hindi or English. No AI model
// or external service is called; anything it cannot answer can be raised to the PG / DPMU.

type Intent = "price" | "mandi" | "benefit" | "field" | "advisory" | "payment" | "pg" | "plan" | "demand" | "help";

const KEYWORDS: [Intent, string[]][] = [
  ["price", ["price", "rate", "bhav", "भाव", "कीमत", "दाम", "रेट"]],
  ["mandi", ["mandi", "मंडी", "nearest market", "नज़दीकी बाज़ार"]],
  ["plan", ["crop plan", "my plan", "sowing", "फसल योजना", "बुवाई", "मेरी फसल"]],
  ["benefit", ["benefit", "scheme", "subsidy", "dbt", "yojana", "योजना", "लाभ", "सब्सिडी", "अनुदान", "डीबीटी"]],
  ["field", ["weather", "rain", "soil", "moisture", "irrigat", "water", "मौसम", "बारिश", "मिट्टी", "नमी", "सिंचाई", "पानी"]],
  ["advisory", ["advice", "advisory", "pest", "disease", "कीट", "रोग", "बीमारी", "सलाह"]],
  ["payment", ["payment", "paid", "sale", "sold", "order", "lot", "भुगतान", "पेमेंट", "बिक्री", "ऑर्डर", "पैसे"]],
  ["demand", ["demand", "buyer", "shep", "माँग", "मांग", "खरीदार"]],
  ["pg", [" pg", "pg ", "group", "fpo", "समूह", "पीजी"]],
];

const QUICK: { intent: Intent; en: string; hi: string }[] = [
  { intent: "price", en: "Today's prices", hi: "आज के भाव" },
  { intent: "mandi", en: "Nearest mandis", hi: "नज़दीकी मंडियाँ" },
  { intent: "benefit", en: "My benefit status", hi: "मेरी लाभ स्थिति" },
  { intent: "field", en: "Soil and weather", hi: "मिट्टी और मौसम" },
  { intent: "advisory", en: "Advisories", hi: "सलाह" },
  { intent: "payment", en: "My sales and payments", hi: "मेरी बिक्री और भुगतान" },
  { intent: "demand", en: "Buyer demand", hi: "खरीदार की माँग" },
  { intent: "pg", en: "My Producer Group", hi: "मेरा उत्पादक समूह" },
];

function detect(text: string): Intent {
  const s = ` ${text.toLowerCase()} `;
  return KEYWORDS.find(([, words]) => words.some((w) => s.includes(w)))?.[0] ?? "help";
}

const L = (lang: Lang, en: string, hi: string) => (lang === "hi" ? hi : en);
const rs = (n: number) => `Rs ${Math.round(n).toLocaleString("en-IN")}`;

function answer(intent: Intent, f: FarmerMember, lang: Lang): string {
  const pg = pgById(f.pg_id);
  const crops = [...new Set(plansByFarmer(f.farmer_id).map((p) => p.crop))];
  switch (intent) {
    case "price": {
      const sig = marketSignalsForCrops(pg?.primary_crops ?? crops).filter((s) => s.district === f.district);
      if (!sig.length) return L(lang, `No recent price data for your crops in ${f.district} yet.`, `${f.district} में आपकी फसलों का हाल का भाव अभी उपलब्ध नहीं है।`);
      return sig
        .map((s) => L(lang,
          `${s.crop}: average ${rs(s.avg_price_per_qtl)}/Qtl, ${s.direction === "Rising" ? "rising" : s.direction === "Falling" ? "falling" : "steady"} (${s.price_change_pct > 0 ? "+" : ""}${s.price_change_pct}%).`,
          `${s.crop}: औसत ${rs(s.avg_price_per_qtl)}/क्विंटल, भाव ${s.direction === "Rising" ? "बढ़ रहा है" : s.direction === "Falling" ? "घट रहा है" : "स्थिर है"} (${s.price_change_pct > 0 ? "+" : ""}${s.price_change_pct}%)।`))
        .join("\n");
    }
    case "mandi": {
      const home = seededFarmerHome(f);
      if (!home) return L(lang, "Your location is not on record yet.", "आपका स्थान अभी दर्ज नहीं है।");
      const near = HARYANA_MANDIS.map((m) => ({ m, km: haversineMeters(home, m) / 1000 })).sort((a, b) => a.km - b.km).slice(0, 3);
      return L(lang, "Nearest mandis (straight-line distance):\n", "नज़दीकी मंडियाँ (सीधी दूरी):\n") + near.map((x) => `• ${x.m.name}, ${x.m.district}: ${x.km.toFixed(0)} km`).join("\n");
    }
    case "benefit": {
      const claims = benefitsByFarmer(f.farmer_id);
      if (!claims.length) return L(lang, "You have no benefit claim on record. Ask your PG manager about MFMB, Bhavantar Bharpai or the horticulture insurance scheme.", "आपका कोई लाभ दावा दर्ज नहीं है। MFMB, भावांतर भरपाई या बागवानी बीमा योजना के बारे में अपने पीजी प्रबंधक से पूछें।");
      return claims
        .map((c) => L(lang,
          `${c.scheme}: ${c.status}. Claimed ${rs(c.amount_claimed)}${c.amount_disbursed ? `, ${rs(c.amount_disbursed)} credited` : ""}.`,
          `${c.scheme}: ${c.status === "Disbursed" ? "भुगतान हो गया" : c.status === "Sanctioned" ? "स्वीकृत" : c.status === "Rejected" ? "अस्वीकृत" : c.status === "Under Verification" ? "सत्यापन में" : "आवेदन किया"}। दावा ${rs(c.amount_claimed)}${c.amount_disbursed ? `, ${rs(c.amount_disbursed)} खाते में आए` : ""}।`))
        .join("\n");
    }
    case "field": {
      const r = fieldReadingsByFarmer(f.farmer_id);
      if (!r.length) return L(lang, "No field readings for your plots yet.", "आपके खेतों की कोई रीडिंग अभी नहीं है।");
      return r
        .map((x) => {
          const tip =
            x.advisory_flag === "Low Moisture" ? L(lang, "Soil is dry: irrigate in the next 1-2 days.", "मिट्टी सूखी है: 1-2 दिन में सिंचाई करें।")
            : x.advisory_flag === "Heat Stress" ? L(lang, "High heat: irrigate in the evening and watch for wilting.", "तेज़ गर्मी: शाम को सिंचाई करें और मुरझाने पर नज़र रखें।")
            : x.advisory_flag === "Excess Rainfall" ? L(lang, "Heavy rain: check drainage to avoid waterlogging.", "भारी बारिश: जलभराव से बचने के लिए निकासी देखें।")
            : L(lang, "Conditions are normal.", "स्थिति सामान्य है।");
          return L(lang, `Plot ${x.parcel_id}: soil moisture ${x.soil_moisture_pct}%, ${x.ambient_temperature_c} °C. ${tip}`, `खेत ${x.parcel_id}: मिट्टी में नमी ${x.soil_moisture_pct}%, तापमान ${x.ambient_temperature_c} °C। ${tip}`);
        })
        .join("\n") + L(lang, "\n(Readings are simulated in this demo.)", "\n(इस डेमो में रीडिंग सिम्युलेटेड हैं।)");
    }
    case "advisory": {
      const a = advisoriesForFarmer(f);
      if (!a.length) return L(lang, "No advisory for you right now.", "अभी आपके लिए कोई सलाह नहीं है।");
      return a.map((x) => `• ${x.title} (${x.issuing_authority})`).join("\n");
    }
    case "payment": {
      const lots = lotsByFarmer(f.farmer_id);
      const payouts = transactions.filter((t) => t.type === "Farmer Payout" && lots.some((l) => l.order_id === t.order_id));
      if (!lots.length) return L(lang, "No lots or sales recorded for you yet.", "आपकी कोई बिक्री या लॉट अभी दर्ज नहीं है।");
      const lotLine = lots.map((l) => `• ${l.lot_id}: ${l.crop}, ${l.quantity_qtl} Qtl, ${l.stage}`).join("\n");
      const pay = payouts.length
        ? L(lang, `\nPayouts recorded: ${payouts.map((p) => `${rs(p.amount)} (${p.status})`).join(", ")}. PG payouts are shared among pooled members.`, `\nदर्ज भुगतान: ${payouts.map((p) => `${rs(p.amount)} (${p.status})`).join(", ")}। पीजी का भुगतान सभी सदस्यों में बँटता है।`)
        : L(lang, "\nNo payout recorded yet.", "\nअभी कोई भुगतान दर्ज नहीं है।");
      return L(lang, "Your lots:\n", "आपके लॉट:\n") + lotLine + pay;
    }
    case "demand": {
      const plans = SHEP_PLANS.filter((p) => p.pg_id === f.pg_id);
      if (!plans.length) return L(lang, "No buyer plan for your Producer Group yet.", "आपके उत्पादक समूह के लिए अभी कोई खरीदार योजना नहीं है।");
      return plans
        .map((p) => L(lang,
          `${p.crop}: buyers want ${p.indicative_demand_qtl} Qtl (${p.market_window}), indicative price Rs ${p.indicative_price_range_per_qtl.min}-${p.indicative_price_range_per_qtl.max}/Qtl.`,
          `${p.crop}: खरीदारों को ${p.indicative_demand_qtl} क्विंटल चाहिए (${p.market_window}), संभावित भाव Rs ${p.indicative_price_range_per_qtl.min}-${p.indicative_price_range_per_qtl.max}/क्विंटल।`))
        .join("\n");
    }
    case "pg":
      return pg
        ? L(lang, `${pg.name}, ${pg.district}. ${pg.member_count} members, ${pg.total_land_acres} acres. Main crops: ${pg.primary_crops.join(", ")}. Registration ${pg.registration_no}.`, `${pg.name}, ${pg.district}। ${pg.member_count} सदस्य, ${pg.total_land_acres} एकड़। मुख्य फसलें: ${pg.primary_crops.join(", ")}। पंजीकरण ${pg.registration_no}।`)
        : L(lang, "You are not linked to a Producer Group.", "आप किसी उत्पादक समूह से जुड़े नहीं हैं।");
    case "plan": {
      const plans = plansByFarmer(f.farmer_id);
      if (!plans.length) return L(lang, "No crop plan recorded yet.", "अभी कोई फसल योजना दर्ज नहीं है।");
      return plans.map((p) => L(lang, `• ${p.crop} (${p.season}): ${p.area_acres} acres, about ${p.expected_yield_qtl} Qtl expected, harvest by ${p.expected_harvest_date}.`, `• ${p.crop} (${p.season}): ${p.area_acres} एकड़, लगभग ${p.expected_yield_qtl} क्विंटल अनुमानित, कटाई ${p.expected_harvest_date} तक।`)).join("\n");
    }
    default:
      return L(lang, "I can help with prices, nearest mandis, benefit status, soil and weather, advisories, your sales and payments, buyer demand and your Producer Group. Tap a topic below or type your question.", "मैं भाव, नज़दीकी मंडी, लाभ स्थिति, मिट्टी और मौसम, सलाह, आपकी बिक्री और भुगतान, खरीदार की माँग और आपके उत्पादक समूह की जानकारी दे सकता हूँ। नीचे कोई विषय चुनें या अपना सवाल लिखें।");
  }
}

interface Msg {
  from: "bot" | "me";
  text: string;
}

export const ASSISTANT_NAME = { en: "Kisan Mitra", hi: "किसान मित्र" };

// The conversation itself, reused by the floating popup and the full-page assistant.
export function AssistantChat({ farmer, className = "" }: { farmer: FarmerMember; className?: string }) {
  const { lang } = useLang();
  const [input, setInput] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [lastQuestion, setLastQuestion] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (msgs.length === 0) {
      setMsgs([{ from: "bot", text: L(lang, `Namaste ${farmer.name}! I am Kisan Mitra, your Haryana Fresh assistant.\n`, `नमस्ते ${farmer.name}! मैं किसान मित्र हूँ, आपका हरियाणा फ्रेश सहायक।\n`) + answer("help", farmer, lang) }]);
    }
  }, [msgs.length, farmer, lang]);

  useEffect(() => {
    // Braces matter: scrollIntoView can return a Promise, which React would treat as a cleanup function.
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [msgs]);

  const ask = (text: string, intent?: Intent) => {
    if (!text.trim()) return;
    const i = intent ?? detect(text);
    setLastQuestion(text);
    setMsgs((m) => [...m, { from: "me", text }, { from: "bot", text: answer(i, farmer, lang) }]);
    setInput("");
  };

  const escalate = () => {
    if (!lastQuestion) return;
    communityPosts.unshift({
      post_id: `PST-BOT-${Date.now()}`,
      type: "Question",
      title: lastQuestion.slice(0, 80),
      body: `${lastQuestion} (raised from Kisan Mitra)`,
      crop: null,
      district: farmer.district,
      pg_id: farmer.pg_id,
      author_farmer_id: farmer.farmer_id,
      posted_on: new Date().toISOString().slice(0, 10),
      resolution_status: "Open",
      moderation_status: "Visible",
      flagged_reason: null,
      replies: [],
    });
    setMsgs((m) => [...m, { from: "bot", text: L(lang, "Your question is posted in E-Community for your PG manager and the DPMU team.", "आपका सवाल ई-समुदाय में आपके पीजी प्रबंधक और डीपीएमयू टीम के लिए भेज दिया गया है।") }]);
    setLastQuestion("");
  };

  return (
    <div className={`flex flex-col min-h-0 ${className}`}>
      <div className="flex-1 overflow-y-auto p-3 space-y-2 bg-surface min-h-0">
        {msgs.map((m, i) => (
          <div key={i} className={`max-w-[85%] whitespace-pre-line rounded-xl px-3 py-2 text-sm ${m.from === "me" ? "ml-auto bg-gt-purple text-white" : "bg-white border border-border text-ink"}`}>
            {m.text}
          </div>
        ))}
        {lastQuestion && (
          <button className="text-xs font-semibold text-gt-purple hover:underline" onClick={escalate}>
            {L(lang, "Not answered? Ask my PG / DPMU", "जवाब नहीं मिला? पीजी / डीपीएमयू से पूछें")}
          </button>
        )}
        <div ref={endRef} />
      </div>
      <div className="px-3 pt-2 flex flex-wrap gap-1.5 border-t border-border">
        {QUICK.map((q) => (
          <button key={q.intent} className="text-[11px] rounded-full border border-border px-2.5 py-1 text-muted hover:border-gt-purple hover:text-gt-purple" onClick={() => ask(L(lang, q.en, q.hi), q.intent)}>
            {L(lang, q.en, q.hi)}
          </button>
        ))}
      </div>
      <form className="flex gap-2 p-3" onSubmit={(e) => { e.preventDefault(); ask(input); }}>
        <input className="input flex-1" value={input} onChange={(e) => setInput(e.target.value)} placeholder={L(lang, "Type your question...", "अपना सवाल लिखें...")} />
        <button className="btn-primary !px-3" type="submit" aria-label="Send"><Send size={16} /></button>
      </form>
    </div>
  );
}

// Floating shortcut available on every screen for the Farmer and PG Manager personas.
export function FarmerChatbot() {
  const { role } = useRole();
  const { lang } = useLang();
  const { pathname } = useLocation();
  const farmer = farmerById(role.scopedFarmerId ?? "");
  const [open, setOpen] = useState(false);

  if (!farmer || (role.id !== "farmer" && role.id !== "pg_manager") || pathname === "/assistant") return null;

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="no-print fixed bottom-6 left-6 lg:left-[280px] z-40 inline-flex items-center gap-2 rounded-full bg-gt-orange text-white px-4 py-3 shadow-cardhover hover:bg-gt-orange-dark"
        >
          <MessageCircleQuestion size={18} /> {L(lang, "Ask Kisan Mitra", "किसान मित्र से पूछें")}
        </button>
      )}
      {open && (
        <div className="no-print fixed bottom-6 left-4 lg:left-[280px] z-40 w-[calc(100vw-2rem)] max-w-sm h-[32rem] flex flex-col rounded-2xl bg-white shadow-cardhover border border-border overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 bg-gt-purple text-white">
            <div className="flex items-center gap-2">
              <Bot size={18} />
              <div className="leading-tight">
                <div className="text-sm font-bold">{L(lang, ASSISTANT_NAME.en, ASSISTANT_NAME.hi)}</div>
                <div className="text-[10px] text-white/70">{L(lang, "Automated answers from your platform data", "आपके प्लेटफ़ॉर्म डेटा से स्वचालित जवाब")}</div>
              </div>
            </div>
            <button onClick={() => setOpen(false)} aria-label="Close"><X size={18} /></button>
          </div>
          <AssistantChat farmer={farmer} className="flex-1" />
        </div>
      )}
    </>
  );
}
