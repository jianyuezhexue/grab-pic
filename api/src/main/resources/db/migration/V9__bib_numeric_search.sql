-- Strip only leading letters. Keep leading zeros and any embedded letters.
CREATE INDEX bib_numeric_search ON photo_bib_detections
    (album_id, ltrim(bib_number, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'), photo_id);
