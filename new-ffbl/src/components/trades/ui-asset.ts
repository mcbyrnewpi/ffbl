// An asset as the trade summary and flow diagram draw it: which team sends it and which
// block (`trade-block-<teamId>`) it ends up in. Kept from the drag-and-drop builder, whose
// zones these were.
export type UIAsset = {
  id: string;
  type: 'PLAYER' | 'PICK';
  dbId: string;
  name: string;
  sourceTeamId: string;
  currentZone: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the trade page passes Prisma rows as is
  meta?: any;
};
