"use client";

import { useTranslations } from "next-intl";

import { ReportStandardsCard } from "@/components/internal/ReportStandardsCard";

/** The report page's own Standards card: the client chose ISO 19579:2006, shown read-only. */
export function StandardsCardExample() {
  const t = useTranslations("docs.staff.specialIds.example");
  return (
    <ReportStandardsCard
      methods={[
        {
          templateId: "sulfur",
          name: t("method"),
          options: ["PN-G-04584:2001", "ISO 19579:2006"],
          clientChoice: "ISO 19579:2006",
        },
      ]}
      values={{ sulfur: "ISO 19579:2006" }}
      onChange={() => {}}
    />
  );
}
