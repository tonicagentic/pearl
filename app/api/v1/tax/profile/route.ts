import { decryptSecret } from "@/lib/finance/crypto";
import { isPearlSession, requirePearlSession } from "@/lib/finance/session";
import { prisma } from "@/lib/finance/prisma";
import { withUserDb } from "@/lib/finance/db";
import { z } from "zod";
import { check, taxYear } from "@/lib/finance/tax/document-review";
import { filingStatus, stateCode, taxRequest } from "../year-setup/inputs";

function lastFourFromEnc(enc: string | null | undefined) {
  if (!enc) return null;
  try {
    const plain = decryptSecret(enc).replace(/\D/g, "");
    return plain.length >= 4 ? plain.slice(-4) : null;
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const session = await requirePearlSession(request);
  if (!isPearlSession(session)) return session;
  return withUserDb(session.user.id, async () => {
    const profile = await prisma.taxProfile.findFirst();
    if (!profile) {
      return Response.json({
        profile: {
          filingStatus: "",
          residentState: "",
          legalName: null,
          occupation: null,
          addressLine1: null,
          addressLine2: null,
          city: null,
          state: null,
          zip: null,
          phone: null,
          spouseLegalName: null,
          notes: null,
          hasSsn: false,
          ssnLast4: null,
          hasSpouseSsn: false,
          spouseSsnLast4: null,
        },
      });
    }
    return Response.json({
      profile: {
        filingStatus: profile.filingStatus,
        residentState: profile.residentState,
        legalName: profile.legalName,
        occupation: profile.occupation,
        addressLine1: profile.addressLine1,
        addressLine2: profile.addressLine2,
        city: profile.city,
        state: profile.state,
        zip: profile.zip,
        phone: profile.phone,
        spouseLegalName: profile.spouseLegalName,
        notes: profile.notes,
        hasSsn: Boolean(profile.ssnEnc),
        ssnLast4: lastFourFromEnc(profile.ssnEnc),
        hasSpouseSsn: Boolean(profile.spouseSsnEnc),
        spouseSsnLast4: lastFourFromEnc(profile.spouseSsnEnc),
      },
    });
  });
}

const field = z.string().trim().max(2000).nullable().transform((s) => s || null).optional();
const number = z.string().trim().regex(/^(?:\d{3}-?\d{2}-?\d{4})?$/).optional();
const profileEdit = z.object({
  filingStatus: filingStatus.optional(), residentState: stateCode.optional(),
  legalName: field, occupation: field, addressLine1: field, addressLine2: field,
  city: field, state: field, zip: field, phone: field, spouseLegalName: field, notes: field,
  ssn: number, spouseSsn: number, clearSsn: z.boolean().optional(), clearSpouseSsn: z.boolean().optional(),
  year: taxYear.optional(),
});

export function PUT(request: Request) {
  return taxRequest(request, async () => {
    const { ssn, spouseSsn, clearSsn, clearSpouseSsn, year: _year, ...fields } = profileEdit.parse(await request.json());
    const existing = await prisma.taxProfile.findFirst();
    check(existing || (fields.filingStatus && fields.residentState), "Choose a filing status and resident state.");
    check(!(ssn && clearSsn) && !(spouseSsn && clearSpouseSsn), "Choose either replace or clear.");
    const { encryptSecret } = await import("@/lib/finance/crypto");
    const data = {
      ...fields,
      ...(ssn ? { ssnEnc: encryptSecret(ssn.replaceAll("-", "")) } : clearSsn ? { ssnEnc: null } : {}),
      ...(spouseSsn ? { spouseSsnEnc: encryptSecret(spouseSsn.replaceAll("-", "")) }
        : clearSpouseSsn ? { spouseSsnEnc: null } : {}),
    };
    if (existing) {
      if (Object.keys(data).length) await prisma.taxProfile.update({ where: { id: existing.id }, data });
    } else await prisma.taxProfile.create({ data });
    return { ok: true };
  });
}
