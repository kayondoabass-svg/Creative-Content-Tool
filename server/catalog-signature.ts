import { createHmac } from "node:crypto";
import { sharingPublicKey, sharingSignature } from "./sharing-signature";
function catalogSecret(secret = process.env.SESSION_SECRET) {
  if (!secret || secret.length < 16) throw new Error("SESSION_SECRET is required for catalog storage.");
  return createHmac("sha256", secret).update("brightboard-catalog:v1").digest("hex");
}
export const catalogPublicKey = (secret?: string) => sharingPublicKey(catalogSecret(secret));
export const catalogSignature = (body: string, secret?: string) => sharingSignature(body, catalogSecret(secret));
