-- Optional, any time after publishing the Worker that lists by expiry: nothing reads this index any more, and every ad still writes to it.
DROP INDEX IF EXISTS services_recent;
