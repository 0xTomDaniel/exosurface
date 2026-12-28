// Imported first by what checks with zod on the page: there zod would try `new Function` as it makes its first object, and Pi Roam's
// security policy refuses and reports that.
import { config } from "zod/v4";

config({ jitless: true });
