import { requireAdmin } from "@/lib/auth/dal";
import { previewReport, ExperimentManagerError, type ReportHeader } from "@/lib/experiment-manager/client";
import { pdfResponse } from "@/lib/experiment-manager/pdf";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ contextId: string }> };

/**
 * What publishing the ticket's report would issue now, for staff to check: nothing is
 * recorded and nobody is emailed. Why it cannot be built (not completed, a missing
 * result) is shown as text.
 */
export async function GET(_req: Request, { params }: Params) {
  return preview(params);
}

/** The same with the report header staff are filling in (JSON body). */
export async function POST(req: Request, { params }: Params) {
  let header: ReportHeader;
  try {
    header = (await req.json()) as ReportHeader;
  } catch {
    return text("The report header is not valid JSON.", 400);
  }
  return preview(params, header);
}

async function preview(params: Params["params"], header?: ReportHeader) {
  const session = await requireAdmin();
  const { contextId } = await params;
  try {
    const { pdf, layout } = await previewReport(session.userId, contextId, header);
    return pdfResponse(pdf, "report-preview.pdf", false, layout ? { "X-Report-Layout": layout } : {});
  } catch (error) {
    if (error instanceof ExperimentManagerError && error.status < 500) {
      return text(error.detail ?? "The report cannot be previewed.", error.status);
    }
    throw error;
  }
}

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
