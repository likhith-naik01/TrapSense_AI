import React, { useState, useRef } from "react";
import {
  Box,
  Button,
  Typography,
  List,
  ListItem,
  ListItemText,
  IconButton,
  Collapse,
  Chip,
  Paper,
} from "@mui/material";
import {
  FolderOpen,
  ExpandMore,
  ExpandLess,
  Image as ImageIcon,
  Close,
} from "@mui/icons-material";
import { styled } from "@mui/material/styles";

const VisuallyHiddenInput = styled("input")({
  clip: "rect(0 0 0 0)",
  clipPath: "inset(50%)",
  height: 1,
  overflow: "hidden",
  position: "absolute",
  bottom: 0,
  left: 0,
  whiteSpace: "nowrap",
  width: 1,
});

function FolderUpload({ onFolderSelect, onClear, disabled = false }) {
  const [folderStructure, setFolderStructure] = useState(null);
  const [expandedFolders, setExpandedFolders] = useState(new Set());
  const fileInputRef = useRef(null);

  // Parse files into folder structure
  const parseFilesToStructure = (files) => {
    const structure = {
      name: "root",
      path: "",
      folders: {},
      files: [],
      totalFiles: 0,
      totalSize: 0,
    };

    files.forEach((file) => {
      // Get relative path from webkitRelativePath
      const path = file.webkitRelativePath || file.name;
      const parts = path.split("/");
      const fileName = parts[parts.length - 1];
      const folderPath = parts.slice(0, -1);

      // Skip non-image files
      if (!file.type.startsWith("image/")) {
        return;
      }

      structure.totalFiles++;
      structure.totalSize += file.size;

      // Navigate/create folder structure
      let currentLevel = structure;
      folderPath.forEach((folderName, index) => {
        if (!currentLevel.folders[folderName]) {
          currentLevel.folders[folderName] = {
            name: folderName,
            path: folderPath.slice(0, index + 1).join("/"),
            folders: {},
            files: [],
            totalFiles: 0,
            totalSize: 0,
          };
        }
        currentLevel = currentLevel.folders[folderName];
        currentLevel.totalFiles++;
        currentLevel.totalSize += file.size;
      });

      // Add file to the deepest folder
      currentLevel.files.push({
        name: fileName,
        path: path,
        size: file.size,
        type: file.type,
        file: file,
      });
    });

    return structure;
  };

  const handleFolderSelect = (event) => {
    const files = Array.from(event.target.files);
    if (files.length === 0) return;

    const structure = parseFilesToStructure(files);
    setFolderStructure(structure);

    // Auto-expand root folders
    const rootFolders = Object.keys(structure.folders);
    setExpandedFolders(new Set(rootFolders.map((f) => structure.folders[f].path)));

    // Pass the structure and files to parent
    if (onFolderSelect) {
      onFolderSelect({
        structure,
        files: files.filter((f) => f.type.startsWith("image/")),
      });
    }
  };

  const toggleFolder = (path) => {
    const newExpanded = new Set(expandedFolders);
    if (newExpanded.has(path)) {
      newExpanded.delete(path);
    } else {
      newExpanded.add(path);
    }
    setExpandedFolders(newExpanded);
  };

  const handleClear = () => {
    setFolderStructure(null);
    setExpandedFolders(new Set());
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    if (onClear) {
      onClear();
    }
  };

  const renderFolder = (folder, level = 0) => {
    const isExpanded = expandedFolders.has(folder.path);
    const hasSubfolders = Object.keys(folder.folders).length > 0;
    const hasFiles = folder.files.length > 0;

    return (
      <Box key={folder.path}>
        {folder.name !== "root" && (
          <ListItem
            sx={{
              pl: level * 3,
              cursor: hasSubfolders || hasFiles ? "pointer" : "default",
              "&:hover": { bgcolor: "action.hover" },
            }}
            onClick={() => (hasSubfolders || hasFiles) && toggleFolder(folder.path)}
          >
            <FolderOpen sx={{ mr: 1, color: "warning.main" }} />
            <ListItemText
              primary={folder.name}
              secondary={`${folder.totalFiles} images • ${(folder.totalSize / 1024).toFixed(1)} KB`}
            />
            {(hasSubfolders || hasFiles) &&
              (isExpanded ? <ExpandLess /> : <ExpandMore />)}
          </ListItem>
        )}

        <Collapse in={folder.name === "root" || isExpanded} timeout="auto">
          {/* Render subfolders */}
          {hasSubfolders &&
            Object.values(folder.folders).map((subfolder) =>
              renderFolder(subfolder, level + 1)
            )}

          {/* Render files */}
          {hasFiles &&
            folder.files.map((file) => (
              <ListItem key={file.path} sx={{ pl: (level + 1) * 3 }}>
                <ImageIcon sx={{ mr: 1, fontSize: 16, color: "action.active" }} />
                <ListItemText
                  primary={file.name}
                  secondary={`${(file.size / 1024).toFixed(1)} KB`}
                  primaryTypographyProps={{ variant: "body2" }}
                  secondaryTypographyProps={{ variant: "caption" }}
                />
              </ListItem>
            ))}
        </Collapse>
      </Box>
    );
  };

  return (
    <Box>
      <Box display="flex" alignItems="center" gap={2}>
        <Button
          component="label"
          variant="outlined"
          startIcon={<FolderOpen />}
          disabled={disabled}
        >
          Select Folder
          <VisuallyHiddenInput
            ref={fileInputRef}
            type="file"
            webkitdirectory="true"
            directory="true"
            multiple
            onChange={handleFolderSelect}
            disabled={disabled}
          />
        </Button>

        {folderStructure && (
          <Chip
            label={`${folderStructure.totalFiles} images selected`}
            color="primary"
            variant="outlined"
            onDelete={handleClear}
          />
        )}
      </Box>

      {folderStructure && folderStructure.totalFiles > 0 && (
        <Paper variant="outlined" sx={{ mt: 2, maxHeight: 400, overflow: "auto" }}>
          <Box p={2}>
            <Box display="flex" justifyContent="space-between" alignItems="center" mb={1}>
              <Typography variant="subtitle2">Folder Structure:</Typography>
              <IconButton size="small" onClick={handleClear}>
                <Close fontSize="small" />
              </IconButton>
            </Box>
            <List dense disablePadding>
              {renderFolder(folderStructure)}
            </List>
          </Box>
        </Paper>
      )}

      {folderStructure && folderStructure.totalFiles === 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
          No image files found in the selected folder.
        </Typography>
      )}
    </Box>
  );
}

export default FolderUpload;