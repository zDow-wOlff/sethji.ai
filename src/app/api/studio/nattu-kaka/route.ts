import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedOrgContext } from "@/lib/supabase/org";
import { processNattuKakaCommand } from "@/lib/agents/nattuKaka";
import { transcribeAudioWithGemini } from "@/lib/ai/geminiClient";

const NattuSchema = z.object({
  messageBody: z.string().min(1),
  simulateEmployeePhone: z.string().nullable().optional(),
});

export async function POST(request: Request) {
  const ctx = await getAuthenticatedOrgContext();
  if (!ctx?.organization) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const contentType = request.headers.get("content-type") ?? "";
    let messageBody = "";
    let simulateEmployeePhone: string | null | undefined = null;

    if (contentType.includes("multipart/form-data")) {
      const fd = await request.formData();
      const audioFile = fd.get("audio") as File | null;
      const empPhone = fd.get("simulateEmployeePhone");
      simulateEmployeePhone = empPhone ? String(empPhone) : null;

      if (audioFile) {
        const buf = Buffer.from(await audioFile.arrayBuffer());
        const transcribed = await transcribeAudioWithGemini({
          base64Audio: buf.toString("base64"),
          mimeType: audioFile.type || "audio/ogg",
          contextHint: "staff",
        });
        messageBody = transcribed.transcript;
      } else {
        messageBody = String(fd.get("messageBody") ?? "").trim();
      }

      if (!messageBody) {
        return NextResponse.json(
          { error: "Missing audio or messageBody" },
          { status: 400 }
        );
      }
    } else {
      const body = await request.json();
      const parsed = NattuSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
      }
      messageBody = parsed.data.messageBody;
      simulateEmployeePhone = parsed.data.simulateEmployeePhone;
    }

    const result = await processNattuKakaCommand({
      organization: ctx.organization,
      senderPhone: simulateEmployeePhone ?? null,
      senderRole: simulateEmployeePhone ? undefined : ctx.role,
      senderUserId: ctx.user.id,
      senderName: ctx.user.fullName ?? ctx.organization.owner_name,
      messageBody,
    });
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Nattu Kaka error" },
      { status: 500 }
    );
  }
}
