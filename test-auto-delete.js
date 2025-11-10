const axios = require('axios');

const BASE_URL = 'http://localhost:5000/api';

async function testAutoDelete() {
    console.log('🧪 Testing Contact-Company Auto-Delete Functionality\n');
    
    try {
        // Step 1: Create a test company
        console.log('1. Creating test company...');
        const companyData = {
            name: 'AutoDelete Test Company',
            industry: 'Testing',
            contact: 'test@autodeletecompany.com',
            esg_score: 75
        };
        
        const companyResponse = await axios.post(`${BASE_URL}/companies`, companyData);
        const companyId = companyResponse.data.id;
        console.log(`✅ Created company: ${companyData.name} (ID: ${companyId})`);
        
        // Step 2: Create a contact for this company
        console.log('\n2. Creating contact for the company...');
        const contactData = {
            name: 'Test Contact',
            email: 'test@autodeletecompany.com',
            phone: '+1-555-0123',
            company: 'AutoDelete Test Company',
            role: 'user',
            designation: 'Test Manager',
            linkedin: 'https://linkedin.com/in/testcontact'
        };
        
        const contactResponse = await axios.post(`${BASE_URL}/contacts`, contactData);
        const contactId = contactResponse.data.id;
        console.log(`✅ Created contact: ${contactData.name} (ID: ${contactId})`);
        
        // Step 3: Verify company exists
        console.log('\n3. Verifying company exists...');
        const companiesBeforeDelete = await axios.get(`${BASE_URL}/companies`);
        const companyExists = companiesBeforeDelete.data.some(c => c.id === companyId);
        console.log(`✅ Company exists: ${companyExists}`);
        
        // Step 4: Delete the contact
        console.log('\n4. Deleting the contact...');
        await axios.delete(`${BASE_URL}/contacts/${contactId}`);
        console.log('✅ Contact deleted successfully');
        
        // Step 5: Check if company was auto-deleted
        console.log('\n5. Checking if company was auto-deleted...');
        const companiesAfterDelete = await axios.get(`${BASE_URL}/companies`);
        const companyStillExists = companiesAfterDelete.data.some(c => c.id === companyId);
        
        if (companyStillExists) {
            console.log('❌ FAIL: Company still exists after deleting its last contact');
            console.log('   This indicates the auto-delete functionality is not working');
            
            // Cleanup: manually delete the company
            await axios.delete(`${BASE_URL}/companies/${companyId}`);
            console.log('🧹 Cleaned up: Manually deleted the company');
        } else {
            console.log('✅ SUCCESS: Company was automatically deleted when its last contact was removed');
        }
        
        // Step 6: Test with multiple contacts
        console.log('\n6. Testing with multiple contacts...');
        
        // Create company again
        const company2Response = await axios.post(`${BASE_URL}/companies`, {
            ...companyData,
            name: 'AutoDelete Test Company 2'
        });
        const company2Id = company2Response.data.id;
        
        // Create two contacts
        const contact1Response = await axios.post(`${BASE_URL}/contacts`, {
            ...contactData,
            name: 'Test Contact 1',
            email: 'test1@autodeletecompany2.com',
            company: 'AutoDelete Test Company 2'
        });
        
        const contact2Response = await axios.post(`${BASE_URL}/contacts`, {
            ...contactData,
            name: 'Test Contact 2',
            email: 'test2@autodeletecompany2.com',
            company: 'AutoDelete Test Company 2'
        });
        
        console.log('✅ Created company with 2 contacts');
        
        // Delete first contact
        await axios.delete(`${BASE_URL}/contacts/${contact1Response.data.id}`);
        console.log('✅ Deleted first contact');
        
        // Check company still exists
        const companiesAfterFirstDelete = await axios.get(`${BASE_URL}/companies`);
        const companyStillExistsAfterFirst = companiesAfterFirstDelete.data.some(c => c.id === company2Id);
        
        if (companyStillExistsAfterFirst) {
            console.log('✅ Company still exists after deleting first contact (correct behavior)');
        } else {
            console.log('❌ Company was deleted too early (should only delete when ALL contacts are removed)');
        }
        
        // Delete second contact
        await axios.delete(`${BASE_URL}/contacts/${contact2Response.data.id}`);
        console.log('✅ Deleted second contact');
        
        // Check company is now deleted
        const companiesAfterSecondDelete = await axios.get(`${BASE_URL}/companies`);
        const companyStillExistsAfterSecond = companiesAfterSecondDelete.data.some(c => c.id === company2Id);
        
        if (companyStillExistsAfterSecond) {
            console.log('❌ Company still exists after deleting all contacts');
            // Cleanup
            await axios.delete(`${BASE_URL}/companies/${company2Id}`);
        } else {
            console.log('✅ Company was automatically deleted after removing all contacts');
        }
        
        console.log('\n🎉 Auto-delete functionality test completed!');
        
    } catch (error) {
        console.error('❌ Test failed:', error.response?.data || error.message);
    }
}

// Run the test
testAutoDelete();