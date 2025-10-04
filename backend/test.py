"""
Test script to verify the complete ML pipeline is working

Run this after starting your FastAPI server:
python test_predictions.py
"""

import requests
import json
import time
from pathlib import Path

# Configuration
API_BASE = "http://localhost:8000/api"
TEST_IMAGE_PATH = "path/to/test/image.jpg"  # Update this path

def test_ml_pipeline():
    """Test the complete upload -> process -> predict pipeline"""
    
    print("=" * 60)
    print("Testing TrapSense ML Pipeline")
    print("=" * 60)
    
    # Note: This test assumes you have authentication set up
    # You'll need to add your auth token here
    headers = {
        "Authorization": "Bearer YOUR_TOKEN_HERE",
        "Content-Type": "application/json"
    }
    
    # Test 1: Health check
    print("\n1. Testing API health...")
    try:
        response = requests.get(f"{API_BASE.replace('/api', '')}/")
        print(f"   ✓ API is running: {response.json()}")
    except Exception as e:
        print(f"   ✗ API not accessible: {e}")
        return
    
    # Test 2: Get presigned URL
    print("\n2. Getting presigned URL...")
    try:
        response = requests.post(
            f"{API_BASE}/media/presign-batch",
            headers=headers,
            json={"file_names": ["test_image.jpg"]}
        )
        response.raise_for_status()
        presign_data = response.json()
        print(f"   ✓ Got presigned URL")
        
        upload_url = presign_data["files"][0]["upload_url"]
        file_url = presign_data["files"][0]["file_url"]
        
    except Exception as e:
        print(f"   ✗ Failed to get presigned URL: {e}")
        return
    
    # Test 3: Upload to S3 (skipped if no test image)
    if Path(TEST_IMAGE_PATH).exists():
        print("\n3. Uploading image to S3...")
        try:
            with open(TEST_IMAGE_PATH, 'rb') as f:
                response = requests.put(
                    upload_url,
                    data=f,
                    headers={"Content-Type": "image/jpeg"}
                )
            response.raise_for_status()
            print(f"   ✓ Image uploaded to S3")
        except Exception as e:
            print(f"   ✗ Failed to upload: {e}")
            return
    else:
        print("\n3. Skipping S3 upload (no test image)")
        file_url = "https://example.com/test.jpg"  # Use dummy URL
    
    # Test 4: Create media record
    print("\n4. Creating media record...")
    try:
        response = requests.post(
            f"{API_BASE}/media/batch",
            headers=headers,
            json={"files": [{"file_url": file_url, "file_type": "image"}]}
        )
        response.raise_for_status()
        media_data = response.json()
        media_id = media_data[0]["id"]
        print(f"   ✓ Media record created: {media_id}")
    except Exception as e:
        print(f"   ✗ Failed to create media: {e}")
        return
    
    # Test 5: Poll for predictions
    print("\n5. Polling for predictions (max 60 seconds)...")
    max_attempts = 60
    attempt = 0
    predictions = None
    
    while attempt < max_attempts:
        attempt += 1
        try:
            response = requests.get(
                f"{API_BASE}/predictions/{media_id}",
                headers=headers
            )
            
            if response.status_code == 200:
                predictions = response.json()
                print(f"   ✓ Predictions received after {attempt} seconds!")
                break
            elif response.status_code == 404:
                print(f"   ⏳ Attempt {attempt}/{max_attempts}: Not ready yet...")
                time.sleep(1)
            else:
                print(f"   ✗ Unexpected status: {response.status_code}")
                break
                
        except Exception as e:
            print(f"   ✗ Error: {e}")
            break
    
    # Test 6: Display results
    if predictions:
        print("\n6. Prediction Results:")
        print("-" * 60)
        print(f"   Classification: {predictions.get('classification')}")
        print(f"   Confidence: {predictions.get('confidence'):.2%}")
        print(f"   Species: {predictions.get('species')}")
        
        pred_data = predictions.get('predictions', [])
        if pred_data:
            print(f"\n   Detections ({len(pred_data)}):")
            for i, det in enumerate(pred_data, 1):
                print(f"      {i}. {det.get('class_name')}: {det.get('confidence'):.2%}")
        
        print("-" * 60)
        print("\n✓ Pipeline test completed successfully!")
    else:
        print("\n✗ Pipeline test failed - no predictions received")
    
    print("\n" + "=" * 60)

if __name__ == "__main__":
    test_ml_pipeline()