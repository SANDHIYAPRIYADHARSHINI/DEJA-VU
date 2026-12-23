import {
  ApplicationFlagsBitField,
  GatewayIntentBits,
  ChannelType,
  PermissionFlagsBits as P,
} from 'discord.js';
import { notify, deliver } from './dispatch.mjs';
import { report, reviewCounts } from './morning.mjs';
import { decide, readCampaign } from './review.mjs';

export function gateway(auto, flags) {
  const plain =
    auto &&
    new ApplicationFlagsBitField(flags).any(['GatewayMessageContent', 'GatewayMessageContentLimited']);
  const intents = [GatewayIntentBits.Guilds];
  if (auto) intents.push(GatewayIntentBits.GuildMessages);
  if (plain) intents.push(GatewayIntentBits.MessageContent);
  return { plain, intents };
}

export function privateChannel(channel, guild, bot) {
  return (
    channel?.type === ChannelType.GuildText &&
    channel.guildId === guild.id &&
    channel.permissionsFor(guild.roles.everyone)?.has(P.ViewChannel) === false &&
    channel.permissionsFor(bot)?.has([P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory]) ===
      true
  );
}

export function recordClick(db, interaction, context, load = readCampaign) {
  const { channel, guild, owner, mode, campaign } = context;
  const actor = interaction.user.id;
  if (!owner || actor !== owner || interaction.guildId !== guild || interaction.channelId !== channel)
    return false;
  const match = /^dv:(approve|reject):([a-f0-9-]{36})$/.exec(interaction.customId);
  if (!match) return false;
  const [, action, id] = match;
  const row = db
    .prepare(
      'SELECT campaign FROM reviews WHERE id=? AND channel=? AND mode=? AND message=? AND decision IS NULL',
    )
    .get(id, channel, mode, interaction.message.id);
  if (!row || (campaign && row.campaign !== campaign)) return false;
  const fresh = load(row.campaign);
  if (mode === 'demo' && fresh.state.status !== 'completed') return false;
  // A newer live card for the same incident supersedes an old campaign's buttons.
  if (
    db
      .prepare(
        `SELECT 1 FROM reviews original JOIN reviews newer ON newer.incident=original.incident
      AND newer.channel=original.channel AND newer.mode=original.mode AND newer.rowid>original.rowid
      WHERE original.id=? AND newer.campaign<>original.campaign`,
      )
      .get(id)
  )
    return false;
  return decide(
    db,
    { id, action, actor, owner, channel, mode, campaign: row.campaign, message: interaction.message.id },
    fresh.requests,
  );
}

export const rehearsal = '**REHEARSAL • recorded campaign • no real approval**\n';

export async function handoff(db, context, data, send, card) {
  const { channel, campaign, mode } = context;
  const prefix = mode === 'demo' ? rehearsal : '';
  let failed = 0;
  for (const item of data.requests) {
    try {
      await notify(db, context, item, (id, options) => send({ ...card(item, id, campaign), ...options }));
    } catch {
      failed++;
    }
  }
  // A broken review card must not silence the shift's handover.
  if (data.state.status !== 'running') {
    await deliver(
      db,
      channel,
      campaign,
      (options) => {
        const decisions = reviewCounts(db, campaign, channel, mode);
        const warning = failed ? '\nReview notification delivery incomplete. Check the local log.' : '';
        return send({
          content: prefix + report(data.summary(), data.issues, decisions) + warning,
          ...options,
        });
      },
      mode,
    );
  }
  if (failed) throw new Error('Review delivery incomplete');
}
