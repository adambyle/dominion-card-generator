// For the pages that are only text.

import { startCounting } from "./count";

startCounting(location.pathname.includes("privacy") ? "privacy" : "about");
