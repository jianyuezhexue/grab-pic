CREATE TABLE admins (
    user_id varchar(255) PRIMARY KEY CHECK (btrim(user_id) <> ''),
    email varchar(255) NOT NULL CHECK (email = btrim(email) AND email <> ''),
    enabled boolean NOT NULL DEFAULT true,
    remark varchar(255),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX uq_admins_email ON admins (lower(email));

CREATE FUNCTION touch_admin_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := statement_timestamp();
    RETURN NEW;
END;
$$;

CREATE TRIGGER admins_updated_at BEFORE UPDATE ON admins
    FOR EACH ROW EXECUTE FUNCTION touch_admin_updated_at();
