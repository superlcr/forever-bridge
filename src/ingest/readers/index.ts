// Registry of third-party SavedVariables readers.
import { auctionatorReader } from "./auctionator.ts";
import { journalatorReader } from "./journalator.ts";
import { instanceLogV2Reader, legacyInstanceLogReader } from "./instancelog.ts";
import { questieCharReader, questieReader } from "./questie.ts";
import { skillUpForeverReader } from "./skillupforever.ts";
import type { ThirdPartyReader } from "./types.ts";

export const READERS: readonly ThirdPartyReader[] = [
  auctionatorReader, journalatorReader, questieReader, questieCharReader, instanceLogV2Reader, legacyInstanceLogReader, skillUpForeverReader,
];

export const accountReaders = () => READERS.filter((r) => r.scope === "account");
export const characterReaders = () => READERS.filter((r) => r.scope === "character");
