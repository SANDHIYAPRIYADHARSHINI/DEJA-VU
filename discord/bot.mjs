import {startSharing} from './manual.mjs';
import { listen } from './chat.mjs';
import { REST, Routes, Client, Events, MessageFlags } from 'discord.js';
import { discover, report } from './morning.mjs';
import { gateway, handoff, privateChannel, recordClick, rehearsal } from './bridge.mjs';
import { reported } from './dispatch.mjs';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { root, uuid } from '../phase3/files.ts';
import { readCampaign, openStore } from './review.mjs';

const [command, supplied] = process.argv.slice(2);
const auto = command === 'auto';
const demo = command === 'demo';
const campaign =
  supplied ?? (['demo', 'preview'].includes(command) ? '926f7113-06f3-49c2-bc52-79e27ca4a224' : '');
const local = join(import.meta.dirname, '.env.local');
if (!['preview', 'status'].includes(command) && existsSync(local)) process.loadEnvFile(local);
const { DISCORD_GUILD_ID: guildId, DISCORD_CHANNEL_ID: channelId } = process.env;
const prefix = demo ? rehearsal : '';
let client;
function fail() {
  console.error(
    'Discord unavailable. Check configuration, bot access, channel privacy and campaign ID. No merge was authorized.',
  );
  client?.destroy();
  process.exitCode = 1;
}
function card(r, id, campaign) {
  const buttons = ['approve', 'reject'].map((action, i) => ({
    type: 2,
    style: i ? 4 : 3,
    label: i ? 'Reject' : 'Approve for review',
    custom_id: 'dv:' + action + ':' + id,
  }));
  if (demo && campaign === '926f7113-06f3-49c2-bc52-79e27ca4a224')
    buttons.push({
      type: 2,
      style: 5,
      label: 'Recorded evidence',
      url: 'https://deja-vu-nightshift.vercel.app/#repair-lab',
    });
  return {
    content: prefix + '**DÉJÀ VU • Review requested**',
    embeds: [
      {
        color: 0x40dff2,
        title: 'Booking repair · ' + r.incident,
        description: [
          'Campaign ' + campaign,
          'Candidate ' + r.revision,
          'Patch ' + r.patch,
          'Skeptic passed ' + r.tests + ' tests and typecheck.',
          'Approval records your review only. Remote candidate analysis is pending. No merge or deployment.',
        ].join('\n'),
      },
    ],
    components: [{ type: 1, components: buttons }],
  };
}

async function start() {
  if (command === 'status') {
    const log = openStore();
    console.table(
      log.prepare('SELECT kind,mode,campaign,delivered FROM dispatch ORDER BY rowid DESC LIMIT 20').all(),
    );
    console.table(
      log
        .prepare(
          'SELECT mode,campaign,incident,revision,decision,decided FROM reviews ORDER BY rowid DESC LIMIT 20',
        )
        .all(),
    );
    log.close();
    return;
  }
  if (command === 'preview') {
    const data = readCampaign(campaign);
    console.log('Offline preview • ' + 'Distinct requests: ' + data.requests.length);
    for (const item of data.requests) console.log(card(item, 'preview', campaign).embeds[0].description);
    console.log(report(data.summary(), data.issues));
    return;
  }
  if (
    !['demo', 'watch', 'check', 'auto'].includes(command) ||
    ![channelId, guildId].every((v) => /^\d{17,20}$/.test(v))
  )
    throw Error();
  if (!auto && command !== 'check') {
    if (!uuid.test(campaign)) throw Error();
    const { state } = readCampaign(campaign);
    if (demo ? state.status !== 'completed' : state.status !== 'running') {
      console.error('Use demo for completed runs. Watch requires an active campaign UUID.');
      throw Error();
    }
  }
  let flags = 0;
  if (auto) {
    const api = new REST({ version: '10' }).setToken(process.env.DISCORD_BOT_TOKEN);
    flags = (await api.get(Routes.currentApplication())).flags ?? 0;
  }
  const { plain, intents } = gateway(auto, flags);
  client = new Client({ intents, allowedMentions: { parse: [] } });
  client.on(Events.Error, () => console.error('Discord connection error.'));
  client.once(Events.ClientReady, () => connect(plain).catch(fail));
  await client.login(process.env.DISCORD_BOT_TOKEN);
}

async function connect(plain) {
  const guild = await client.guilds.fetch(guildId);
  let channel = await guild.channels.fetch(channelId);
  const owner = guild.ownerId;
  function permitted(candidate = channel) {
    return privateChannel(candidate, guild, client.user) && guild.ownerId === owner;
  }
  if (!permitted()) throw Error();
  console.log('Private channel verified. Only the server owner may decide.');
  if (command === 'check') {
    client.destroy();
    return;
  }
  const db = openStore();
  if (auto) {
    startSharing(async payload=>{
      if(!client.isReady() || (await guild.fetch()).ownerId!==owner) throw Error('Bot unavailable');
      const target=await guild.channels.fetch(channelId,{force:true});
      if(!permitted(target))throw Error('Channel unavailable');
      return target.send(payload);
    });
    listen(client, owner, channelId, guildId, plain, db, permitted);
    db.exec('CREATE TABLE IF NOT EXISTS chat_start(pid INTEGER PRIMARY KEY, plain INTEGER)');
    db.prepare('INSERT OR REPLACE INTO chat_start VALUES(?,?)').run(process.pid, Number(plain));
    console.log(
      plain
        ? 'Owner chat enabled. Ask for the morning report.'
        : 'Mention the bot to ask about the latest shift.',
    );
  }
  const mode = demo ? 'demo' : 'live';
  client.on(Events.InteractionCreate, async (i) => {
    if (!i.isButton() || !i.customId.startsWith('dv:')) return;
    try {
      if (
        i.guildId !== guildId ||
        i.channelId !== channelId ||
        i.user.id !== owner ||
        guild.ownerId !== owner ||
        !permitted()
      ) {
        await i.reply({
          content: 'Only the designated server owner can review here.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      channel = await guild.channels.fetch(channelId, { force: true });
      if ((await guild.fetch()).ownerId !== owner || !permitted()) throw Error();
      const ok = recordClick(db, i, {
        owner,
        guild: guildId,
        channel: channelId,
        campaign: auto ? null : campaign,
        mode,
      });
      if (!ok) {
        await i.editReply('Expired, already reviewed or unrelated request.');
        return;
      }
      const result =
        prefix +
        (i.customId.startsWith('dv:approve:') ? 'Approved for further review.' : 'Rejected.') +
        ' Merge remains blocked.';
      await i.editReply(result);
      await i.message.edit({ content: result, components: [] });
    } catch {
      console.error('Could not complete Discord interaction. Check local review status.');
      if (i.deferred && !i.replied)
        await i.editReply('Check the local decision log before retrying.').catch(() => {});
    }
  });
  const stamps = new Map();
  async function poll(campaign) {
    if (!client.isReady()) return;
    const stamp = statSync(join(root, 'runs', 'campaigns', campaign, 'state.json')).mtimeMs;
    if (stamp === stamps.get(campaign)) return;
    const data = readCampaign(campaign);
    channel = await guild.channels.fetch(channelId, { force: true });
    if (!permitted() || guild.ownerId !== owner) throw Error();
    await handoff(
      db,
      { channel: channelId, campaign, mode },
      data,
      (payload) => {
        if (!permitted()) throw new Error('Channel access changed');
        return channel.send(payload);
      },
      card,
    );
    if (data.state.status === 'running' || reported(db, channelId, campaign, mode))
      stamps.set(campaign, stamp);
  }
  if (auto) console.log('Automatic Discord handovers enabled for shifts targeting at least six hours.');
  console.log('Listening for decisions. Keep this terminal open. Ctrl+C stops the bot.');
  async function tick() {
    try {
      const ids = auto ? discover(db, channelId) : [campaign];
      for (const id of ids) {
        try {
          await poll(id);
        } catch {
          console.error('Could not deliver for ' + id + '. Retrying in 5 seconds.');
        }
      }
    } catch {
      console.error('Delivery paused. Check channel access and evidence. Retrying in 5 seconds.');
    }
    setTimeout(tick, 5000);
  }
  await tick();
}
start().catch(fail);
