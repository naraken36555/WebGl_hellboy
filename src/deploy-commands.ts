import { REST, Routes } from "discord.js";
import { config } from "./config.js";
import { commands } from "./discord/commands.js";

/**
 * スラッシュコマンドを Discord に登録する。
 * COMMAND_GUILD_IDS を設定していればそのギルドに即時反映され、
 * 未設定ならグローバル登録 (反映まで最大 1 時間) になる。
 */
async function main(): Promise<void> {
  const rest = new REST({ version: "10" }).setToken(config.discordToken);
  const body = commands.map((command) => command.toJSON());

  if (config.commandGuildIds.length > 0) {
    for (const guildId of config.commandGuildIds) {
      await rest.put(Routes.applicationGuildCommands(config.discordClientId, guildId), { body });
      console.log(`✔ ギルド ${guildId} にコマンドを登録しました (${body.length} 件)`);
    }
    return;
  }

  await rest.put(Routes.applicationCommands(config.discordClientId), { body });
  console.log(`✔ グローバルにコマンドを登録しました (${body.length} 件)。反映まで最大 1 時間かかります。`);
}

main().catch((error: unknown) => {
  console.error("コマンド登録に失敗しました:", error);
  process.exitCode = 1;
});
