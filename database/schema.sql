-- One private workspace. Every saved revision is an independent restore point.
CREATE TABLE revisions (
  guid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) UNIQUE,
  revision BIGINT UNSIGNED PRIMARY KEY,
  saved_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  document JSON NOT NULL
) ENGINE=InnoDB;

CREATE TABLE browsers (
  guid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT (UUID()) UNIQUE,
  id CHAR(12) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  approved BOOLEAN NOT NULL DEFAULT FALSE,
  expires BIGINT NOT NULL,
  INDEX (expires)
) ENGINE=InnoDB;
-- The random bearer link must never be a project or record identifier.
CREATE TABLE view_links (
  project CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  guid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE
) ENGINE=InnoDB;

-- A published tour freezes its own narration, camera path and room projection.
-- Saving a later draft has no effect on the public snapshot.
CREATE TABLE demos (
  guid CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  room CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  version INT UNSIGNED NOT NULL,
  title VARCHAR(100) NOT NULL,
  draft MEDIUMTEXT NOT NULL,
  link CHAR(36) CHARACTER SET ascii COLLATE ascii_bin UNIQUE,
  snapshot MEDIUMTEXT,
  INDEX (room)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
