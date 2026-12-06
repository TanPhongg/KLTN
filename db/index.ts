import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("Biến môi trường DATABASE_URL chưa được thiết lập.");
}

// Khởi tạo kết nối postgres-js tới Supabase
const client = postgres(connectionString, { prepare: false });

// Xuất ra đối tượng db để dùng chung cho toàn bộ dự án
export const db = drizzle(client, { schema });
