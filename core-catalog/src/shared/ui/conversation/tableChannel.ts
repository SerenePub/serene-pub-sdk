/**
 * 🚧 The **table channel**: where a genre's rolls, checks and calculations are
 * written, never the story's history. A genre that wants it lists
 * {@link TABLE_CHANNEL_DECL} in its `SessionShape.channels`. The SDK owns the
 * declaration and its `table: true` marker (`tableChannelOf` reads it); the
 * catalogue re-exports both names.
 */
export { TABLE_CHANNEL, TABLE_CHANNEL_DECL } from '@serene-pub/sdk'
