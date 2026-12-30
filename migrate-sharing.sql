-- Run once as the database owner. Existing revision documents remain immutable.
ALTER TABLE revisions ADD COLUMN guid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) UNIQUE;
ALTER TABLE browsers ADD COLUMN guid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) UNIQUE;

-- The random bearer link must never be a project or record identifier.
CREATE TABLE view_links (
  project CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  guid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE
) ENGINE=InnoDB;
