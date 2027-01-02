export type LogStatus = 'waiting' | 'ok' | 'not-found' | 'error';

// With the game closed, a log that was read says it is waiting, like the badge on Start here, and one that was not found
// says to open the game: its folder is then known.
export const shownLogStatus = (status: LogStatus, gameMissing: boolean | undefined): LogStatus | 'open-game' => {
  if (!gameMissing) return status;
  return status === 'ok' ? 'waiting' : status === 'not-found' ? 'open-game' : status;
};
