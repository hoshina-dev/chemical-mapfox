"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { ReportStandardsCard } from "@/components/internal/ReportStandardsCard";

/** The report page's own Standards card: the client chose ISO 19579:2006, staff can change or clear it. */
export function StandardsCardExample() {
  const t = useTranslations("docs.staff.specialIds.example");
  const [values, setValues] = useState<Record<string, string>>({ sulfur: "ISO 19579:2006" });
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
      values={values}
      onChange={(id, value) => setValues((v) => ({ ...v, [id]: value }))}
    />
  );
}
