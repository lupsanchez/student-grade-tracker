import path from "node:path";
import { Font } from "@react-pdf/renderer";

/** Family name used in built-in PDF report cards. */
export const PDF_SANS = "PlusJakartaSans";

let registered = false;

/**
 * Register locally bundled Plus Jakarta Sans TTFs for @react-pdf/renderer.
 * Paths are resolved from process.cwd() so serverless/offline builds work
 * without network fetches.
 */
export function ensurePdfFonts() {
  if (registered) return;
  const dir = path.join(process.cwd(), "fonts", "plus-jakarta-sans");
  Font.register({
    family: PDF_SANS,
    fonts: [
      {
        src: path.join(dir, "PlusJakartaSans-Regular.ttf"),
        fontWeight: 400,
      },
      {
        src: path.join(dir, "PlusJakartaSans-Medium.ttf"),
        fontWeight: 500,
      },
      {
        src: path.join(dir, "PlusJakartaSans-SemiBold.ttf"),
        fontWeight: 600,
      },
      {
        src: path.join(dir, "PlusJakartaSans-Bold.ttf"),
        fontWeight: 700,
      },
    ],
  });
  registered = true;
}
