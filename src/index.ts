import { Client, Events, GatewayIntentBits, Partials } from "discord.js";
import { config } from "./config.js";
import { registerHandlers } from "./discord/handlers.js";

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    // メッセージ本文の取得に必須。Developer Portal で Message Content Intent を有効にすること。
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.Channel],
});

registerHandlers(client);

client.once(Events.ClientReady, (readyClient) => {
  console.log(`✔ ログインしました: ${readyClient.user.tag}`);
  console.log(`  参加サーバー: ${readyClient.guilds.cache.size}`);
  if (config.allowedUserIds.length === 0) {
    console.warn("⚠ ALLOWED_USER_IDS が空です。全てのコマンドが拒否されます。");
  }
});

client.on(Events.Error, (error) => {
  console.error("[client] error:", error);
});

process.on("unhandledRejection", (reason) => {
  console.error("[process] unhandled rejection:", reason);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`\n${signal} を受信しました。終了します…`);
  await client.destroy();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

await client.login(config.discordToken);
