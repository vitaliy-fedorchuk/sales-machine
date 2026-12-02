import type { Metadata } from "next";
import BackLink from "@/components/inner/BackLink";
import ContactCta from "@/components/inner/ContactCta";
import ScrollScene from "@/components/inner/ScrollScene";
import SocialFooter from "@/components/inner/SocialFooter";
import page from "@/components/inner/page.module.css";
import CaseSections from "@/components/keysy/CaseSections";
import { getPublishedCaseList } from "@/lib/cases";
import { getContent } from "@/lib/content";
import { resolveCases } from "@/lib/pages/keysy";

// Список кейсів — з бази. Адмінка скидає кеш сама; а якщо кейси додали в обхід неї (імпорт, сид) —
// сторінка однаково оновиться не пізніше ніж за 10 хвилин.
export const revalidate = 600;

export const metadata: Metadata = {
  title: "Кейсы — Sales Machine",
  description: "Кейсы, которые принесли результат: PR, маркетинг, креатив, брендинг, реклама, ребрендинг.",
};

export default async function KeysyPage() {
  const [P, published] = await Promise.all([getContent("keysy"), getPublishedCaseList()]);
  const cases = resolveCases(published, P.cases);
  return (
    <>
      <BackLink word={P.word} />
      <ScrollScene className={page.page}>
        <section className={page.hero}>
          <div className={page.titleBox}>
            <h1 className={page.title} data-axis-mark="01" data-reveal>
              {P.title}
            </h1>
          </div>
        </section>

        <CaseSections cases={cases} />

        <section className={page.section}>
          <div className={page.ctaWrap}>
            <ContactCta label={P.cta} title={P.contact.title} text={P.contact.text} />
          </div>
        </section>

        <SocialFooter />
      </ScrollScene>
    </>
  );
}
