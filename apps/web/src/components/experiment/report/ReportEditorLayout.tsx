"use client";

import { Text } from "@mantine/core";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ReportBox } from "@/lib/experiment-manager/client";

import { ReportPdfPreview } from "./ReportPdfPreview";
import styles from "./reportEditor.module.css";

/** The page the preview shows, and what it draws there. */
export interface ReportPageView {
  page: number;
  /**
   * Whether any of these keys prints on the page shown: a header field, a method id
   * (its heading or rows), or a "templateId:result" row. Before the preview has drawn,
   * or when it does not say where it draws, everything counts as on the page.
   */
  on: (...keys: string[]) => boolean;
}

/**
 * A report preview beside the fields that fill it, shared by every report page. Both fit
 * the window: the page shrinks to fit, the fields scroll on their own, and `footer` stays
 * below them. Turning the preview's page shows only the fields printed on it.
 */
export function ReportEditorLayout({
  preview,
  header,
  children,
  footer,
}: {
  preview: Omit<
    React.ComponentProps<typeof ReportPdfPreview>,
    "page" | "onPageChange" | "onLayout"
  >;
  /** Above the fields, on every page (status, warnings). */
  header?: React.ReactNode;
  children: (view: ReportPageView) => React.ReactNode;
  /** Below the fields, on every page (the page's actions). */
  footer?: React.ReactNode;
}) {
  const [page, setPage] = useState(1);
  const [boxes, setBoxes] = useState<ReportBox[]>([]);

  const on = (...keys: string[]) =>
    boxes.length === 0 ||
    boxes.some(
      (b) =>
        b.page === page &&
        keys.some((k) => b.key === k || b.key.startsWith(`${k}:`)),
    );

  return (
    <div className={styles.layout}>
      <ReportPdfPreview
        {...preview}
        page={page}
        onPageChange={setPage}
        onLayout={(drawn, count) => {
          setBoxes(drawn);
          setPage((p) => Math.min(p, count));
        }}
      />
      <div className={styles.panel}>
        {header}
        <div className={styles.fields}>{children({ page, on })}</div>
        {footer}
      </div>
    </div>
  );
}

/** For a page with nothing to fill in. */
export function NothingOnPage() {
  const t = useTranslations("staff.reportForm");
  return (
    <Text size="sm" c="dimmed">
      {t("nothingOnPage")}
    </Text>
  );
}
