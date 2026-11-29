import { Bot, Sprout, Users, HandCoins, MapPin } from "lucide-react";
import { Badge, Card, PageHeader, SectionHeader } from "../components/ui";
import { AssistantChat, ASSISTANT_NAME } from "../components/FarmerChatbot";
import { useRole } from "../lib/role";
import { useLang } from "../lib/i18n";
import { benefitsByFarmer, farmerById, lotsByFarmer, pgById, plansByFarmer } from "../data/seed";

const EXAMPLES: [string, string][] = [
  ["What is the price of tomato today?", "आज टमाटर का भाव क्या है?"],
  ["Which mandi is nearest to me?", "मेरे नज़दीक कौन सी मंडी है?"],
  ["When will my scheme money come?", "मेरी योजना का पैसा कब आएगा?"],
  ["Does my field need water?", "क्या मेरे खेत को पानी चाहिए?"],
  ["Is there any pest advisory for me?", "क्या मेरे लिए कोई कीट सलाह है?"],
  ["How many buyers want my crop?", "मेरी फसल के कितने खरीदार हैं?"],
];

// Full-page Kisan Mitra: the same assistant as the floating button, with the farmer's snapshot alongside.
export default function AssistantModule() {
  const { role } = useRole();
  const { lang } = useLang();
  const farmer = farmerById(role.scopedFarmerId ?? "");
  if (!farmer) return <Card><p className="subtle">Kisan Mitra is for farmers and PG managers.</p></Card>;
  const pg = pgById(farmer.pg_id);
  const plans = plansByFarmer(farmer.farmer_id);
  const claims = benefitsByFarmer(farmer.farmer_id);

  return (
    <div>
      <PageHeader
        title={lang === "hi" ? `${ASSISTANT_NAME.hi}: आपका सहायक` : `${ASSISTANT_NAME.en}: your farming assistant`}
        subtitle="Ask about prices, mandis, benefits, soil and weather, advisories and your sales, in Hindi or English"
        icon={<Bot size={20} />}
      />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2 !p-0 overflow-hidden flex flex-col h-[70vh] min-h-[28rem]">
          <AssistantChat farmer={farmer} className="flex-1" />
        </Card>
        <div className="space-y-4">
          <Card>
            <SectionHeader title={lang === "hi" ? "आपकी जानकारी" : "Your snapshot"} />
            <ul className="space-y-2 text-sm text-ink">
              <li className="flex items-center gap-2"><MapPin size={14} className="text-gt-purple" /> {farmer.village}, {farmer.district}</li>
              <li className="flex items-center gap-2"><Users size={14} className="text-gt-purple" /> {pg?.name ?? "-"}</li>
              <li className="flex items-center gap-2"><Sprout size={14} className="text-gt-purple" /> {[...new Set(plans.map((p) => p.crop))].join(", ") || "-"}</li>
              <li className="flex items-center gap-2"><HandCoins size={14} className="text-gt-purple" /> {claims.length} {lang === "hi" ? "लाभ दावे" : "benefit claim(s)"} · {lotsByFarmer(farmer.farmer_id).length} {lang === "hi" ? "लॉट" : "lot(s)"}</li>
            </ul>
          </Card>
          <Card>
            <SectionHeader title={lang === "hi" ? "ऐसे पूछ सकते हैं" : "You can ask"} />
            <div className="flex flex-col gap-1.5">
              {EXAMPLES.map(([en, hi]) => <Badge key={en}>{lang === "hi" ? hi : en}</Badge>)}
            </div>
            <p className="subtle text-xs mt-3">{lang === "hi" ? "जवाब आपके प्लेटफ़ॉर्म डेटा से स्वचालित रूप से बनते हैं। भाव और मौसम इस डेमो में सिम्युलेटेड हैं।" : "Answers are generated automatically from your platform data. Prices and weather are simulated in this demo."}</p>
          </Card>
        </div>
      </div>
    </div>
  );
}
