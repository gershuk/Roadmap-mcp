/**
 * Tag entity
 */

export interface Tag {
  id: string;
  name: string;
  color: string; // Hex color code (e.g., "#FF5733")
  description: string;
  createdAt: string; // ISO 8601 datetime string
}
