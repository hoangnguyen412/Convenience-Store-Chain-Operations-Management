ALTER TABLE products ADD COLUMN image_cell smallint CHECK (image_cell BETWEEN 0 AND 49);
ALTER TABLE employees ADD COLUMN hired_on date;
