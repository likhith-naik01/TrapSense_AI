import React, { useState, useEffect, useRef } from "react";
import Button from "@mui/material/Button";
import { CloudUpload, Delete } from "@mui/icons-material";  
import { styled } from "@mui/material/styles";
import { 
  Box, 
  Grid, 
  Typography, 
  CircularProgress, 
  IconButton,
  Alert,
  LinearProgress,
  Chip
} from "@mui/material";
import { useApi } from "../utils/api.js";
import PredictionDisplay from "../components/common/PredictionDisplay";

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
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState(null);
  const [predictions, setPredictions] = useState({});
  const [loadingPredictions, setLoadingPredictions] = useState({});
  const { makeRequest } = useApi();
  
  // Store polling intervals to clean up on unmount
  const pollingIntervalsRef = useRef({});

  // Cleanup polling intervals on unmount
  useEffect(() => {
    return () => {
      Object.values(pollingIntervalsRef.current).forEach(interval => {
        clearInterval(interval);
      });
    };
  }, []);

  // Poll for predictions
  const pollPredictions = async (mediaId) => {
    try {
      const result = await makeRequest(`predictions/${mediaId}`);
      
      if (result) {
        setPredictions(prev => ({
          ...prev,
          [mediaId]: result
        }));
        setLoadingPredictions(prev => ({ ...prev, [mediaId]: false }));
        return true;
      }
      return false;
    } catch (err) {
      // Check if it's a 404 (predictions not ready yet)
      if (err.status === 404) {
        // Predictions not ready yet - continue polling silently
        return false;
      }
      
      // For other errors, log and stop polling
      console.error(`Error polling predictions for ${mediaId}:`, err);
      setLoadingPredictions(prev => ({ ...prev, [mediaId]: false }));
      return true; // Stop polling on non-404 errors
    }
  };

  // Start polling when new files are uploaded
  const startPolling = (mediaId) => {
    let attempts = 0;
    const maxAttempts = 60; // 60 seconds (1 minute)
    const pollInterval = 1000; // 1 second
    
    setLoadingPredictions(prev => ({ ...prev, [mediaId]: true }));
    
    const interval = setInterval(async () => {
      attempts++;
      const found = await pollPredictions(mediaId);
      
      if (found || attempts >= maxAttempts) {
        clearInterval(interval);
        delete pollingIntervalsRef.current[mediaId];
        
        if (attempts >= maxAttempts && !found) {
          console.warn(`Polling timeout for media ${mediaId}`);
          setLoadingPredictions(prev => ({ ...prev, [mediaId]: false }));
        }
      }
    }, pollInterval);
    
    // Store interval reference for cleanup
    pollingIntervalsRef.current[mediaId] = interval;
  };

  // Handle file selection
  const handleFileSelect = (event) => {
    const selectedFiles = Array.from(event.target.files);
    
    // Validate file types (images only based on accept attribute)
    const validFiles = selectedFiles.filter(file => {
      const isImage = file.type.startsWith('image/');
      if (!isImage) {
        console.warn(`Skipping non-image file: ${file.name}`);
      }
      return isImage;
    });
    
    if (validFiles.length !== selectedFiles.length) {
      setError(`${selectedFiles.length - validFiles.length} non-image file(s) skipped`);
      setTimeout(() => setError(null), 3000);
    }
    
    setFiles(validFiles);
  };

  // Remove a selected file before upload
  const removeFile = (index) => {
    setFiles(prev => prev.filter((_, i) => i !== index));
  };

  // Upload files (batch or single)
  const uploadFiles = async () => {
    if (files.length === 0) return;
    
    setIsUploading(true);
    setError(null);
    setUploadProgress(0);

    try {
      // 1️⃣ Request presigned URLs for all files (batch endpoint)
      const fileNames = files.map(f => f.name);
      
      const presignResp = await makeRequest(`media/presign-batch`, {
        method: "POST",
        body: JSON.stringify({
          file_names: fileNames
        })
      });

      // Handle different response formats
      let presigns;
      if (Array.isArray(presignResp)) {
        presigns = presignResp;
      } else if (presignResp?.files && Array.isArray(presignResp.files)) {
        presigns = presignResp.files;
      } else if (presignResp?.uploads && Array.isArray(presignResp.uploads)) {
        presigns = presignResp.uploads;
      } else if (presignResp?.upload_url) {
        presigns = [presignResp];
      } else {
        throw new Error('Unexpected presign response format');
      }

      // Validate we have matching presigns for all files
      if (presigns.length !== files.length) {
        throw new Error(`Mismatch: ${files.length} files but ${presigns.length} presigned URLs`);
      }

      const uploads = presigns.map((item, idx) => ({
        file: files[idx],
        upload_url: item.upload_url,
        file_url: item.file_url,
        file_type: "image"
      }));

      // 2️⃣ Upload all files to S3 with progress tracking
      let completedUploads = 0;
      
      await Promise.all(uploads.map(async (u) => {
        const contentType = u.file.type || "image/jpeg";
        
        const res = await fetch(u.upload_url, {
          method: "PUT",
          headers: { 
            "Content-Type": contentType
          },
          body: u.file
        });
        
        if (!res.ok) {
          const errorText = await res.text().catch(() => 'Unknown error');
          throw new Error(`S3 upload failed for ${u.file.name}: ${res.status} ${errorText}`);
        }
        
        completedUploads++;
        setUploadProgress((completedUploads / uploads.length) * 100);
      }));

      // 3️⃣ Notify backend to create DB records in batch
      const dbResp = await makeRequest("media/batch", {
        method: "POST",
        body: JSON.stringify({
          files: uploads.map(u => ({ 
            file_url: u.file_url, 
            file_type: u.file_type 
          }))
        })
      });

      // Handle response - could be array or object with files property
      const uploadedFilesArray = Array.isArray(dbResp) ? dbResp : dbResp?.files || [];
      
      if (uploadedFilesArray.length === 0) {
        throw new Error('No files returned from backend');
      }

      setUploadedFiles(prev => [...uploadedFilesArray, ...prev]);
      setFiles([]); // clear selected files
      
      // Start polling for predictions for each uploaded file
      uploadedFilesArray.forEach(file => {
        if (file.id) {
          startPolling(file.id);
        }
      });
      
    } catch (err) {
      console.error("Upload error:", err);
      setError(err.message || "Upload failed");
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
    }
  };

  // Remove an uploaded file from display
  const removeUploadedFile = (fileId) => {
    setUploadedFiles(prev => prev.filter(f => f.id !== fileId));
    setPredictions(prev => {
      const newPreds = { ...prev };
      delete newPreds[fileId];
      return newPreds;
    });
    // Clear polling interval if exists
    if (pollingIntervalsRef.current[fileId]) {
      clearInterval(pollingIntervalsRef.current[fileId]);
      delete pollingIntervalsRef.current[fileId];
    }
  };

  return (
    <Box p={3}>
      <Grid container spacing={3}>
        {/* Upload Controls */}
        <Grid item xs={12}>
          <Box display="flex" alignItems="center" gap={2} flexWrap="wrap">
            <Button 
              component="label" 
              variant="contained" 
              startIcon={<CloudUpload />} 
              disabled={isUploading}
            >
              Select Images
              <VisuallyHiddenInput 
                type="file" 
                onChange={handleFileSelect} 
                multiple 
                accept="image/*" 
              />
            </Button>

            <Button
              onClick={uploadFiles}
              variant="contained"
              color="primary"
              disabled={files.length === 0 || isUploading}
            >
              {isUploading ? (
                <>
                  <CircularProgress size={20} sx={{ mr: 1 }} />
                  Uploading...
                </>
              ) : (
                `Upload ${files.length} ${files.length === 1 ? 'File' : 'Files'}`
              )}
            </Button>

            {files.length > 0 && !isUploading && (
              <Button
                onClick={() => setFiles([])}
                variant="outlined"
                color="secondary"
              >
                Clear All
              </Button>
            )}
          </Box>

          {/* Upload Progress */}
          {isUploading && uploadProgress > 0 && (
            <Box mt={2}>
              <LinearProgress variant="determinate" value={uploadProgress} />
              <Typography variant="caption" color="text.secondary" mt={1}>
                {Math.round(uploadProgress)}% uploaded
              </Typography>
            </Box>
          )}

          {/* Error Display */}
          {error && (
            <Alert severity="error" sx={{ mt: 2 }} onClose={() => setError(null)}>
              {error}
            </Alert>
          )}
        </Grid>

        {/* Selected Files Preview */}
        {files.length > 0 && (
          <Grid item xs={12}>
            <Typography variant="h6" gutterBottom>
              Selected Files ({files.length}):
            </Typography>
            <Box display="flex" flexWrap="wrap" gap={2}>
              {files.map((file, index) => (
                <Box 
                  key={index} 
                  position="relative"
                  sx={{
                    border: '1px solid #ddd',
                    borderRadius: 1,
                    p: 1,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    bgcolor: 'background.paper'
                  }}
                >
                  <Typography variant="body2" noWrap sx={{ maxWidth: 200 }}>
                    {file.name}
                  </Typography>
                  <Chip 
                    label={`${(file.size / 1024).toFixed(1)} KB`} 
                    size="small" 
                    variant="outlined"
                  />
                  <IconButton 
                    size="small" 
                    onClick={() => removeFile(index)}
                    disabled={isUploading}
                  >
                    <Delete fontSize="small" />
                  </IconButton>
                </Box>
              ))}
            </Box>
          </Grid>
        )}

        {/* Uploaded Files with Predictions */}
        {uploadedFiles.length > 0 && (
          <Grid item xs={12}>
            <Typography variant="h6" gutterBottom>
              Uploaded Files & Predictions ({uploadedFiles.length}):
            </Typography>
            <Grid container spacing={2}>
              {uploadedFiles.map((file) => (
                <Grid item xs={12} md={6} key={file.id}>
                  <Box 
                    p={2} 
                    bgcolor="background.paper" 
                    borderRadius={1}
                    sx={{ border: '1px solid #e0e0e0' }}
                  >
                    <Box display="flex" justifyContent="space-between" alignItems="center" mb={1}>
                      <Typography variant="subtitle2" noWrap sx={{ maxWidth: '80%' }}>
                        {file.file_url.split('/').pop()}
                      </Typography>
                      <IconButton 
                        size="small" 
                        onClick={() => removeUploadedFile(file.id)}
                      >
                        <Delete fontSize="small" />
                      </IconButton>
                    </Box>
                    
                    <Box display="flex" gap={2} flexDirection={{ xs: 'column', sm: 'row' }}>
                      <Box 
                        sx={{ 
                          minWidth: { xs: '100%', sm: 200 },
                          maxWidth: { xs: '100%', sm: 300 }
                        }}
                      >
                        <img 
                          src={file.file_url} 
                          alt="Uploaded" 
                          style={{ 
                            width: '100%',
                            height: 'auto',
                            maxHeight: '300px', 
                            objectFit: 'contain',
                            border: '1px solid #ddd',
                            borderRadius: '4px'
                          }} 
                          onError={(e) => {
                            e.target.style.display = 'none';
                            e.target.nextSibling.style.display = 'flex';
                          }}
                        />
                        <Box 
                          display="none" 
                          alignItems="center" 
                          justifyContent="center"
                          sx={{ 
                            height: 200, 
                            bgcolor: '#f5f5f5',
                            border: '1px solid #ddd',
                            borderRadius: '4px'
                          }}
                        >
                          <Typography variant="caption" color="text.secondary">
                            Failed to load image
                          </Typography>
                        </Box>
                      </Box>
                      
                      <Box flex={1} minWidth={0}>
                        <PredictionDisplay 
                          prediction={predictions[file.id]} 
                          loading={loadingPredictions[file.id]}
                        />
                      </Box>
                    </Box>
                  </Box>
                </Grid>
              ))}
            </Grid>
          </Grid>
        )}
      </Grid>
    </Box>
  );
}

export default UploadData;