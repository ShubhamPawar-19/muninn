-- Build a searchable document from memory content and its source quote.
ALTER TABLE "Memory"
ADD COLUMN "searchVector" tsvector
GENERATED ALWAYS AS (
    setweight(
        to_tsvector('english'::regconfig, coalesce("content", '')),
        'A'
    )
    ||
    setweight(
        to_tsvector('english'::regconfig, coalesce("sourceQuote", '')),
        'B'
    )
) STORED;

-- GIN indexes make full-text matching efficient.
CREATE INDEX "Memory_searchVector_idx"
ON "Memory"
USING GIN ("searchVector");