
import "dotenv/config";
import { extractMemories } from "../lib/memory/extractor";
import { GroqProvider } from "../lib/ai/groq";

async function main() {
  const message =
    "I'm building Muninn, an AI research assistant. My goal is to launch it by January 15, 2027. I prefer using PostgreSQL.";

  console.log("Original message:\n", message);

  const result = await extractMemories(message, new GroqProvider());

  console.log("\nExtraction result:");
  console.dir(result, { depth: null });
}

main().catch((error) => {
  console.error("Extraction test failed:", error);
  process.exitCode = 1;
});
