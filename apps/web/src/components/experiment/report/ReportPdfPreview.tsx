"use client";

import {
  ActionIcon,
  Alert,
  Group,
  Loader,
  Paper,
  Stack,
  Text,
  Tooltip,
} from "@mantine/core";
import {
  IconChevronLeft,
  IconChevronRight,
  IconInfoCircle,
} from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";

import type { ReportBox } from "@/lib/experiment-manager/client";

const DEBOUNCE_MS = 600;

/**
 * A report PDF drawn by experiment-manager, one page at a time with a pager. Without a
 * body it GETs `url` (change the url to reload); with one it POSTs it a moment after the
 * last change. The previous drawing stays until the new one is ready; a refused preview
 * shows the server's message. When the response says where it draws each value
 * (X-Report-Layout), `highlight` outlines one, when it is on the page shown (it never
 * turns the page): a header field ("sampleType", "client", ...) or a table row
 * ("templateId:result", with its method's heading row faintly).
 */
export function ReportPdfPreview({
  url,
  body,
  hint,
  hintInfo,
  highlight,
}: {
  url: string;
  /** JSON to POST; each change redraws. */
  body?: string;
  hint: string;
  /** Shown in a tooltip beside the hint, e.g. where each value comes from. */
  hintInfo?: React.ReactNode;
  highlight?: string | null;
}) {
  const t = useTranslations("staff.reportForm");
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pageHeight, setPageHeight] = useState(0);
  const [width, setWidth] = useState(0);
  const [boxes, setBoxes] = useState<ReportBox[]>([]);
  // canvas pixels (CSS) per PDF point at the drawn width
  const [pointScale, setPointScale] = useState(0);
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  // the loading task of the document shown: destroyed (with its worker) when replaced
  const shown = useRef<{ destroy(): Promise<void> } | null>(null);
  useEffect(() => () => void shown.current?.destroy(), []);

  // load: fetch the PDF, then hand its bytes to pdf.js
  useEffect(() => {
    let cancelled = false;
    let task: { destroy(): Promise<void> } | null = null;
    const timer = setTimeout(
      async () => {
        setLoading(true);
        try {
          const res = await fetch(
            url,
            body === undefined
              ? {}
              : {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body,
                },
          );
          if (!res.ok) {
            const text = await res.text();
            if (!cancelled) setError(text || t("loadError"));
            return;
          }
          const layout = res.headers.get("X-Report-Layout");
          const data = await res.arrayBuffer();
          const pdfjs = await import("pdfjs-dist");
          // Each document gets its own worker (ended by destroy), never a shared one.
          pdfjs.GlobalWorkerOptions.workerSrc = new URL(
            "pdfjs-dist/build/pdf.worker.min.mjs",
            import.meta.url,
          ).toString();
          if (cancelled) return;
          const loadingTask = pdfjs.getDocument({ data });
          task = loadingTask;
          const loaded = await loadingTask.promise;
          if (cancelled) return;
          void shown.current?.destroy();
          shown.current = loadingTask;
          task = null;
          setDoc(loaded);
          setBoxes(layout ? (JSON.parse(layout) as ReportBox[]) : []);
          setPage((p) => Math.min(p, loaded.numPages));
          setError(null);
        } catch {
          if (!cancelled) setError(t("loadError"));
        } finally {
          if (!cancelled) setLoading(false);
        }
      },
      body === undefined ? 0 : DEBOUNCE_MS,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
      void task?.destroy();
    };
  }, [url, body, t]);

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.floor(entry?.contentRect.width ?? 0)),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [doc, error]);

  useEffect(() => {
    if (!doc || !canvas.current || width === 0) return;
    let task: { cancel(): void; promise: Promise<void> } | null = null;
    let cancelled = false;
    void doc.getPage(page).then((p) => {
      if (cancelled || !canvas.current) return;
      const base = p.getViewport({ scale: 1 });
      const scale = width / base.width;
      const viewport = p.getViewport({
        scale: scale * window.devicePixelRatio,
      });
      canvas.current.width = viewport.width;
      canvas.current.height = viewport.height;
      setPageHeight(base.height * scale);
      setPointScale(scale);
      task = p.render({ canvas: canvas.current, viewport });
      task.promise.catch(() => {}); // cancelled by the next render
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, page, width]);

  // staff choose the page; a row on another page is simply not outlined
  // a method id outlines its heading, or its one row when it prints a single result
  const target = highlight
    ? (boxes.find((b) => b.key === highlight) ??
      (highlight.includes(":") ? undefined : boxes.find((b) => b.key.startsWith(`${highlight}:`))))
    : undefined;
  const heading = highlight?.includes(":")
    ? boxes.find((b) => b.key === highlight.split(":")[0])
    : undefined;
  const outlined = [
    heading && { box: heading, strong: false },
    target && { box: target, strong: true },
  ].filter(
    (o): o is { box: ReportBox; strong: boolean } => !!o && o.box.page === page,
  );

  const pageCount = doc?.numPages ?? 0;
  return (
    <Stack gap="xs">
      <Group justify="space-between" mih={28}>
        <Group gap={4} wrap="nowrap">
          <Text size="sm" c="dimmed">
            {hint}
          </Text>
          {hintInfo && (
            <Tooltip
              label={hintInfo}
              multiline
              w={340}
              position="bottom-start"
              withArrow
            >
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={hint}
              >
                <IconInfoCircle size={16} />
              </ActionIcon>
            </Tooltip>
          )}
        </Group>
        {pageCount > 1 && (
          <Group gap={4}>
            <ActionIcon
              variant="default"
              aria-label={t("prevPage")}
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              <IconChevronLeft size={16} />
            </ActionIcon>
            <Text size="sm">{t("page", { page, count: pageCount })}</Text>
            <ActionIcon
              variant="default"
              aria-label={t("nextPage")}
              disabled={page >= pageCount}
              onClick={() => setPage(page + 1)}
            >
              <IconChevronRight size={16} />
            </ActionIcon>
          </Group>
        )}
      </Group>
      {error ? (
        <Alert color="red" variant="light" style={{ whiteSpace: "pre-line" }}>
          {error}
        </Alert>
      ) : (
        <Paper
          withBorder
          ref={frame}
          pos="relative"
          style={{ overflow: "hidden", opacity: loading && doc ? 0.6 : 1 }}
        >
          {doc &&
            pointScale > 0 &&
            outlined.map(({ box, strong }) => (
              <div
                key={box.key}
                aria-hidden
                style={{
                  position: "absolute",
                  left: box.x * pointScale,
                  top: box.y * pointScale,
                  width: box.width * pointScale,
                  height: box.height * pointScale,
                  border: `2px solid var(--mantine-color-blue-${strong ? 6 : 3})`,
                  background: `rgba(34, 139, 230, ${strong ? 0.15 : 0.05})`,
                  pointerEvents: "none",
                }}
              />
            ))}
          {!doc && (
            <Group justify="center" p="xl">
              <Loader size="sm" />
            </Group>
          )}
          <canvas
            ref={canvas}
            style={{ display: "block", width, height: doc ? pageHeight : 0 }}
          />
        </Paper>
      )}
    </Stack>
  );
}
