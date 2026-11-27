
import "dotenv/config";

import { prisma } from "../lib/prisma";
import { searchMemories } from "../lib/memory/retrieval/search";

async function main() {
  const user = await prisma.user.findFirst({
    where: {
      memories: {
        some: {},
      },
    },
    select: {
      id: true,
    },
  });

  if (!user) {
    throw new Error("No user with saved memories found.");
  }

  const result = await searchMemories({
    userId: "non-existent-test-user",
    query: "PostgreSQL",
    limit: 10,
  });

  console.log("Isolation test:");
  console.log("Results:", result.total);

  if (result.total !== 0) {
    throw new Error("User isolation test failed.");
  }

  console.log("PASS: No memories returned for another user.");
}

main()
  .catch(console.error)
  .finally(async () => {
    await prisma.$disconnect();
  });
