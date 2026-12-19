import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedOrgContext } from "@/lib/supabase/org";
import { processBaghaInboundMessage } from "@/lib/agents/bagha";
import { transcribeAudioWithGemini } from "@/lib/ai/geminiClient";

const BaghaSimSchema = z.object({
  customerPhone: z.string().min(8),
  customerName: z.string().nullable().optional(),
  shopName: z.string().nullable().optional(),
  sourceChannel: z.string().default("simulator"),
  messageBody: z.string().min(1),
});

export async function POST(request: Request) {
  const ctx = await getAuthenticatedOrgContext();
  if (!ctx?.organization) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const contentType = request.headers.get("content-type") ?? "";
    let customerPhone = "";
    let customerName: string | null | undefined = null;
    let shopName: string | null | undefined = null;
    let sourceChannel = "simulator";
    let messageBody = "";

    if (contentType.includes("multipart/form-data")) {
      const fd = await request.formData();
      customerPhone = String(fd.get("customerPhone") ?? "");
      sourceChannel = String(fd.get("sourceChannel") ?? "voice_simulator");
      const audioFile = fd.get("audio") as File | null;
      const textBody = String(fd.get("messageBody") ?? "").trim();

      if (audioFile) {
        const buf = Buffer.from(await audioFile.arrayBuffer());
        const transcribed = await transcribeAudioWithGemini({
          base64Audio: buf.toString("base64"),
          mimeType: audioFile.type || "audio/ogg",
          contextHint: "buyer",
        });
        messageBody = `[Voice Note] ${transcribed.transcript}`;
      } else {
        messageBody = textBody;
      }

      if (!customerPhone || !messageBody) {
        return NextResponse.json(
          { error: "Missing customerPhone or audio/messageBody" },
          { status: 400 }
        );
      }
    } else {
      const body = await request.json();
      const parsed = BaghaSimSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: "Invalid message payload", details: parsed.error.flatten() },
          { status: 400 }
        );
      }
      customerPhone = parsed.data.customerPhone;
      customerName = parsed.data.customerName;
      shopName = parsed.data.shopName;
      sourceChannel = parsed.data.sourceChannel;
      messageBody = parsed.data.messageBody;
    }

    const result = await processBaghaInboundMessage({
      organization: ctx.organization,
      customerPhone,
      customerName,
      shopName,
      sourceChannel,
      messageBody,
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Bagha error" },
      { status: 500 }
    );
  }
}
