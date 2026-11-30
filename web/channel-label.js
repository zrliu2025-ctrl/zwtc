// Private spaces have no public channel tag.
export function channelLabel(workspace) {
  return workspace ? workspace.name + (workspace.channel_tag || '') : '';
}
