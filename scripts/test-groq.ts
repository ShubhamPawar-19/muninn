import { GroqProvider } from "../lib/ai/groq";
import "dotenv/config";

async function main() {
  const provider = new GroqProvider();

  const result = await provider.chat({
    messages: [
      {
        role: "user",
        content: "Reply with exactly: Muninn is connected to Groq.",
      },
    ],
    temperature: 0,
    maxTokens: 100,
  });

  console.log("Model:", result.model);
  console.log("Response:", result.content);
}

main().catch(console.error);