import React, { useState } from "react";
import Button from "@mui/material/Button";
import { CloudUpload } from "@mui/icons-material";  
import { styled } from "@mui/material/styles";
import { useApi } from "../utils/api.js";

// Visually hidden input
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

function UploadData() {
  const [files, setFiles] = useState([]);
  const [uploadedFiles, setUploadedFiles] = useState([]);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState(null);
  const { makeRequest } = useApi();

  // Handle file selection
  const handleFileSelect = (event) => {
    const selectedFiles = Array.from(event.target.files);
    setFiles(selectedFiles);
  };

  // Upload files (batch or single)
  const uploadFiles = async () => {
    if (files.length === 0) return;
    setIsUploading(true);
    setError(null);

    const uploaded = [];

    try {
      // 1️⃣ Request presigned URLs for all files (batch endpoint)
      const fileNames = files.map(f => f.name);
      const fileTypes = files.map(f => f.type || (f.name.endsWith('.mp4') ? 'video/mp4' : 'application/octet-stream'));

      const presignResp = await makeRequest(`media/presign-batch`, {
        method: "POST",
        body: JSON.stringify({
          file_names: fileNames,
          file_types: fileTypes
        })
      });

      // presignResp could be several shapes depending on backend:
      // - an array: [{file_name, upload_url, file_url}, ...]
      // - an object with `uploads` property: { uploads: [...] }
      // - a single presign object for one file: { file_name, upload_url, file_url }
      let presigns;
      if (Array.isArray(presignResp)) {
        presigns = presignResp;
      } else if (presignResp && Array.isArray(presignResp.uploads)) {
        presigns = presignResp.uploads;
      } else if (presignResp && Array.isArray(presignResp.files)) {
        // backend returns { files: [...] }
        presigns = presignResp.files;
      } else if (presignResp && presignResp.upload_url) {
        presigns = [presignResp];
      } else {
        throw new Error('Unexpected presign response format');
      }

      const uploads = presigns.map((item, idx) => ({
        file: files[idx],
        upload_url: item.upload_url,
        file_url: item.file_url,
        file_type: (files[idx] && files[idx].type && files[idx].type.startsWith("image")) ? "image" : "video"
      }));

      // 2️⃣ Upload all files concurrently
      await Promise.all(uploads.map(async (u) => {
        const res = await fetch(u.upload_url, {
          method: "PUT",
          headers: { "Content-Type": u.file.type || "application/octet-stream" },
          body: u.file
        });
        if (!res.ok) throw new Error(`S3 upload failed for ${u.file.name}`);
      }));

      // 3️⃣ Notify backend to create DB records in batch
      const dbResp = await makeRequest("media/batch", {
        method: "POST",
        body: JSON.stringify({
          files: uploads.map(u => ({ file_url: u.file_url, file_type: u.file_type }))
        })
      });

      setUploadedFiles(dbResp);
      setFiles([]); // clear selected files
    } catch (err) {
      console.error("Upload error:", err);
      setError(err.message || "Upload failed");
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div>
      <Button component="label" variant="contained" startIcon={<CloudUpload />} disabled={isUploading}>
        Select Files
        <VisuallyHiddenInput type="file" onChange={handleFileSelect} multiple />
      </Button>

      <Button
        onClick={uploadFiles}
        variant="outlined"
        disabled={files.length === 0 || isUploading}
        style={{ marginLeft: "10px" }}
      >
        {isUploading ? "Uploading..." : "Upload"}
      </Button>

      {error && <p style={{ color: "red" }}>{error}</p>}

      <ul>
        {files.map((file, index) => (
          <li key={index}>{file.name}</li>
        ))}
      </ul>

      <h3>Uploaded Files:</h3>
      <ul>
        {uploadedFiles.map((file, index) => (
          <li key={index}>{file.file_url} ({file.file_type})</li>
        ))}
      </ul>
    </div>
  );
}

export default UploadData;
