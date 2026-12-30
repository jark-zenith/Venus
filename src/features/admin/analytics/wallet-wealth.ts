export type WalletAllocation = {
  main_percent: number;
  reserve_percent: number;
  operations_percent: number;
  investment_percent: number;
  tax_percent: number;
};

export const DEFAULT_WALLET_ALLOCATION: WalletAllocation = {
  main_percent: 20, reserve_percent: 25, operations_percent: 30, investment_percent: 15, tax_percent: 10,
};

export const WALLET_DEFINITIONS = [
  { id: "main", label: "Main Wallet", description: "Core business funds", symbol: "M", percentKey: "main_percent" },
  { id: "reserve", label: "Reserve Wallet", description: "Savings and emergency funds", symbol: "R", percentKey: "reserve_percent" },
  { id: "operations", label: "Operations Wallet", description: "Hosting and daily operations", symbol: "O", percentKey: "operations_percent" },
  { id: "investment", label: "Investment Wallet", description: "Expansion and investment capital", symbol: "I", percentKey: "investment_percent" },
  { id: "tax", label: "Tax Wallet", description: "Tax and statutory obligations", symbol: "T", percentKey: "tax_percent" },
] as const;

export type WalletId = (typeof WALLET_DEFINITIONS)[number]["id"];
type WealthTier = {
  id: string; label: string; edition: string; floor: number; nextThreshold: number | null; nextLabel: string;
  colors: [string, string]; ink: string; muted: string;
};

const TIERS: WealthTier[] = [
  { id: "frost", label: "Frost White", edition: "CRYSTAL 01", floor: 0, nextThreshold: 10, nextLabel: "Aqua Crystal", colors: ["#f8fbff", "#b9c9dc"], ink: "#14253a", muted: "#52647a" },
  { id: "aqua", label: "Aqua Crystal", edition: "CRYSTAL 02", floor: 10, nextThreshold: 20, nextLabel: "Sapphire Mist", colors: ["#c9fff8", "#55c6c8"], ink: "#103a43", muted: "#32646b" },
  { id: "sapphire", label: "Sapphire Mist", edition: "CRYSTAL 03", floor: 20, nextThreshold: 30, nextLabel: "Amethyst", colors: ["#d7e5ff", "#668be0"], ink: "#172f61", muted: "#405b91" },
  { id: "amethyst", label: "Amethyst", edition: "CRYSTAL 04", floor: 30, nextThreshold: 40, nextLabel: "Rose Quartz", colors: ["#f0ddff", "#b38adf"], ink: "#462d68", muted: "#6c568c" },
  { id: "rose", label: "Rose Quartz", edition: "CRYSTAL 05", floor: 40, nextThreshold: 50, nextLabel: "Champagne Crystal", colors: ["#ffe1e9", "#e79caf"], ink: "#693347", muted: "#89596b" },
  { id: "champagne", label: "Champagne Crystal", edition: "PERMANENT EDITION", floor: 50, nextThreshold: 100, nextLabel: "Blue Edition", colors: ["#fff2cb", "#c8a65d"], ink: "#4c3916", muted: "#75603b" },
  { id: "blue", label: "Blue", edition: "GROWTH EDITION", floor: 100, nextThreshold: 1_000, nextLabel: "Ruby Edition", colors: ["#c9e5ff", "#3479c7"], ink: "#102e51", muted: "#315a82" },
  { id: "ruby", label: "Ruby Red", edition: "ESTABLISHED EDITION", floor: 1_000, nextThreshold: 10_000, nextLabel: "Bronze Edition", colors: ["#ffc4cc", "#a83d50"], ink: "#4e1825", muted: "#78404a" },
  { id: "bronze", label: "Bronze", edition: "BUSINESS EDITION", floor: 10_000, nextThreshold: 100_000, nextLabel: "Silver Edition", colors: ["#f3d0ac", "#a66b3f"], ink: "#4a2b17", muted: "#76543d" },
  { id: "silver", label: "Silver", edition: "ENTERPRISE EDITION", floor: 100_000, nextThreshold: 1_000_000, nextLabel: "Gold Edition", colors: ["#f4f7fb", "#8794a6"], ink: "#273447", muted: "#586779" },
  { id: "gold", label: "Gold", edition: "MILLIONAIRE EDITION", floor: 1_000_000, nextThreshold: 1_000_000_000, nextLabel: "Diamond Edition", colors: ["#fff0b5", "#b1842d"], ink: "#49340d", muted: "#725923" },
  { id: "diamond", label: "Diamond", edition: "BILLIONAIRE EDITION", floor: 1_000_000_000, nextThreshold: null, nextLabel: "Diamond achieved", colors: ["#e7f6ff", "#91b9d7"], ink: "#19344a", muted: "#4a6c82" },
];

export function getWalletWealthTier(lifetimeNetEarnings: number): WealthTier {
  const earnings = Number.isFinite(lifetimeNetEarnings) ? Math.max(0, lifetimeNetEarnings) : 0;
  return [...TIERS].reverse().find((tier) => earnings >= tier.floor) ?? TIERS[0];
}

export function allocateWalletBalances(netEarnings: number, allocation: WalletAllocation): Record<WalletId, number> {
  const totalCents = Math.round((Number.isFinite(netEarnings) ? netEarnings : 0) * 100);
  const keys = WALLET_DEFINITIONS.map((wallet) => wallet.percentKey);
  const amounts = keys.map((key) => Math.round(totalCents * allocation[key] / 100));
  amounts[amounts.length - 1] = totalCents - amounts.slice(0, -1).reduce((sum, amount) => sum + amount, 0);
  return { main: amounts[0] / 100, reserve: amounts[1] / 100, operations: amounts[2] / 100, investment: amounts[3] / 100, tax: amounts[4] / 100 };
}
