// An asset as the flow diagram draws it: which team sends it and which
// block (`trade-block-<teamId>`) it ends up in. Kept from the drag-and-drop builder, whose
// zones these were.
export type UIAsset = {
  id: string;
  type: 'PLAYER' | 'PICK';
  dbId: string;
  name: string;
  sourceTeamId: string;
  currentZone: string;
};
