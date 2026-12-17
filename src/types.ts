export type DotwrightFile = {
  id: string;
  name: string;
  width: number;
  height: number;
  source: string;
  frames?: import("dotwright-editor").ArtworkFrame[];
  createdAt: number;
  updatedAt: number;
};
